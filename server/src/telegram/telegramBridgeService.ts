import { Api, TelegramClient } from 'telegram';
import { StringSession } from 'telegram/sessions/index.js';
import { NewMessage, type NewMessageEvent } from 'telegram/events/index.js';
import { computeCheck } from 'telegram/Password.js';
import { Logger, LogLevel } from 'telegram/extensions/Logger.js';
import QRCode from 'qrcode';
import { TelegramSessionStore, type TelegramAccountMeta } from './telegramSessionStore.js';

export type TelegramDialogType = 'user' | 'group' | 'channel' | 'bot';

export interface TelegramBridgeStatus {
  apiConfigured: boolean;
  connected: boolean;
  account: TelegramAccountMeta | null;
}

export interface TelegramDialogSummary {
  id: string;
  type: TelegramDialogType;
  title: string;
  username?: string | null;
  unreadCount: number;
  lastMessageText: string;
  lastMessageAt: string | null;
  timeLabel: string;
  pinned: boolean;
  hasAvatar: boolean;
}

export interface TelegramMediaInfo {
  kind: 'photo' | 'video' | 'voice' | 'sticker' | 'document';
  mimeType: string;
  fileName?: string | null;
  sizeBytes?: number | null;
  durationSeconds?: number | null;
  url: string;
}

export interface TelegramChatMessage {
  id: number;
  peerId: string;
  direction: 'in' | 'out';
  senderName: string;
  text: string;
  media?: TelegramMediaInfo | null;
  createdAt: string;
  timeLabel: string;
}

interface PendingAuthEntry {
  client: TelegramClient;
  phone: string;
  phoneCodeHash: string;
  createdAt: number;
}

interface PendingQrEntry {
  client: TelegramClient;
  createdAt: number;
}

interface ActiveClientEntry {
  client: TelegramClient;
  account: TelegramAccountMeta;
  lastUsedAt: number;
}

interface CachedBinary {
  buffer: Buffer;
  mimeType: string;
  fileName?: string;
}

function formatTimeLabel(date: Date): string {
  return date.toTimeString().slice(0, 5);
}

function normalizeTelegramError(err: unknown): { message: string; status: number; code?: string } {
  const raw = err instanceof Error ? err.message : String(err || 'Ошибка Telegram');
  if (/PHONE_NUMBER_INVALID/i.test(raw)) {
    return { status: 400, code: 'PHONE_NUMBER_INVALID', message: 'Некорректный номер телефона. Укажите в формате +77001234567.' };
  }
  if (/PHONE_CODE_INVALID/i.test(raw)) {
    return { status: 400, code: 'PHONE_CODE_INVALID', message: 'Неверный код подтверждения из Telegram.' };
  }
  if (/PHONE_CODE_EXPIRED/i.test(raw)) {
    return { status: 400, code: 'PHONE_CODE_EXPIRED', message: 'Срок действия кода истёк. Запросите новый код.' };
  }
  if (/SESSION_PASSWORD_NEEDED/i.test(raw)) {
    return { status: 200, code: 'SESSION_PASSWORD_NEEDED', message: 'Требуется облачный пароль (2FA) Telegram.' };
  }
  if (/PASSWORD_HASH_INVALID/i.test(raw)) {
    return { status: 400, code: 'PASSWORD_HASH_INVALID', message: 'Неверный облачный пароль (2FA) Telegram.' };
  }
  const floodMatch = raw.match(/FLOOD_WAIT_(\d+)/i);
  if (floodMatch) {
    return { status: 429, code: 'FLOOD_WAIT', message: `Telegram временно ограничил запросы. Подождите ${floodMatch[1]} сек.` };
  }
  if (/AUTH_KEY_UNREGISTERED|SESSION_REVOKED|USER_DEACTIVATED/i.test(raw)) {
    return { status: 401, code: 'SESSION_REVOKED', message: 'Сессия Telegram завершена. Подключите аккаунт заново.' };
  }
  return { status: 500, message: `Ошибка Telegram: ${raw.slice(0, 180)}` };
}

function extractMediaInfo(peerId: string, msg: Api.Message): TelegramMediaInfo | null {
  const media = msg.media;
  if (!media) return null;

  const url = `/api/telegram/media/${encodeURIComponent(peerId)}/${msg.id}`;

  if (media instanceof Api.MessageMediaPhoto) {
    return {
      kind: 'photo',
      mimeType: 'image/jpeg',
      fileName: `tg_photo_${msg.id}.jpg`,
      url,
    };
  }

  if (media instanceof Api.MessageMediaDocument && media.document instanceof Api.Document) {
    const doc = media.document;
    const mimeType = doc.mimeType || 'application/octet-stream';
    const attrs = doc.attributes || [];
    let fileName: string | null = null;
    let durationSeconds: number | null = null;
    let isSticker = false;
    let isVoice = false;
    let isVideo = false;

    for (const attr of attrs) {
      if (attr instanceof Api.DocumentAttributeFilename) {
        fileName = attr.fileName;
      } else if (attr instanceof Api.DocumentAttributeSticker) {
        isSticker = true;
      } else if (attr instanceof Api.DocumentAttributeAudio) {
        durationSeconds = attr.duration || null;
        if (attr.voice) isVoice = true;
      } else if (attr instanceof Api.DocumentAttributeVideo) {
        durationSeconds = attr.duration || null;
        isVideo = true;
      }
    }

    const kind: TelegramMediaInfo['kind'] = isSticker
      ? 'sticker'
      : isVoice
        ? 'voice'
        : isVideo || mimeType.startsWith('video/')
          ? 'video'
          : mimeType.startsWith('image/')
            ? 'photo'
            : 'document';

    return {
      kind,
      mimeType,
      fileName: fileName || `tg_file_${msg.id}`,
      sizeBytes: doc.size ? Number(doc.size) : null,
      durationSeconds,
      url,
    };
  }

  return null;
}

function getEntityDisplayName(entity: unknown): { title: string; username: string | null; type: TelegramDialogType } {
  if (entity instanceof Api.User) {
    const full = [entity.firstName, entity.lastName].filter(Boolean).join(' ').trim();
    return {
      title: full || (entity.username ? `@${entity.username}` : `User ${entity.id}`),
      username: entity.username || null,
      type: entity.bot ? 'bot' : 'user',
    };
  }
  if (entity instanceof Api.Chat) {
    return {
      title: entity.title || `Group ${entity.id}`,
      username: null,
      type: 'group',
    };
  }
  if (entity instanceof Api.Channel) {
    return {
      title: entity.title || `Channel ${entity.id}`,
      username: entity.username || null,
      type: entity.megagroup ? 'group' : 'channel',
    };
  }
  return { title: 'Telegram', username: null, type: 'user' };
}

function resolveMarkedPeerId(peer: Api.TypePeer | undefined): string | null {
  if (!peer) return null;
  if (peer instanceof Api.PeerUser) return String(peer.userId);
  if (peer instanceof Api.PeerChat) return `-${String(peer.chatId)}`;
  if (peer instanceof Api.PeerChannel) return `-100${String(peer.channelId)}`;
  return null;
}

export class TelegramBridgeService {
  private readonly store: TelegramSessionStore;
  private readonly pendingAuth = new Map<string, PendingAuthEntry>();
  private readonly pendingQr = new Map<string, PendingQrEntry>();
  private readonly clients = new Map<string, ActiveClientEntry>();
  private readonly listeners = new Map<string, Set<(msg: TelegramChatMessage) => void>>();
  private readonly mediaCache = new Map<string, CachedBinary>();

  constructor(store: TelegramSessionStore) {
    this.store = store;
  }

  private getApiCredentials(): { apiId: number; apiHash: string } | null {
    const rawId = (process.env.TELEGRAM_API_ID || '').trim();
    const apiHash = (process.env.TELEGRAM_API_HASH || '').trim();
    const apiId = Number(rawId);
    if (!Number.isInteger(apiId) || apiId <= 0 || !apiHash) return null;
    return { apiId, apiHash };
  }

  isApiConfigured(): boolean {
    return this.getApiCredentials() !== null;
  }

  private createClient(sessionString = ''): TelegramClient {
    const creds = this.getApiCredentials();
    if (!creds) {
      throw new Error('TELEGRAM_API_ID и TELEGRAM_API_HASH не настроены на сервере.');
    }
    return new TelegramClient(new StringSession(sessionString), creds.apiId, creds.apiHash, {
      connectionRetries: 3,
      useWSS: false,
      deviceModel: 'NEXUS Desktop',
      systemVersion: 'Windows 11',
      appVersion: '2.0.0',
      baseLogger: new Logger(LogLevel.NONE),
    });
  }

  private attachRealtimeHandler(userId: string, client: TelegramClient): void {
    client.addEventHandler(async (event: NewMessageEvent) => {
      try {
        const msg = event.message;
        if (!msg) return;
        const peerId = resolveMarkedPeerId(msg.peerId);
        if (!peerId) return;

        let senderName = msg.out ? 'Вы' : 'Собеседник';
        try {
          const sender = await msg.getSender();
          if (sender) {
            senderName = getEntityDisplayName(sender).title;
          }
        } catch {
          // ignore sender resolution errors
        }

        const dateObj = msg.date ? new Date(msg.date * 1000) : new Date();
        const chatMsg: TelegramChatMessage = {
          id: msg.id,
          peerId,
          direction: msg.out ? 'out' : 'in',
          senderName,
          text: msg.message || '',
          media: extractMediaInfo(peerId, msg),
          createdAt: dateObj.toISOString(),
          timeLabel: formatTimeLabel(dateObj),
        };

        const subs = this.listeners.get(userId);
        if (!subs || subs.size === 0) return;
        for (const fn of subs) {
          try {
            fn(chatMsg);
          } catch {
            // ignore subscriber error
          }
        }
      } catch {
        // ignore malformed incoming update
      }
    }, new NewMessage({}));
  }

  subscribeUpdates(userId: string, listener: (msg: TelegramChatMessage) => void): () => void {
    let set = this.listeners.get(userId);
    if (!set) {
      set = new Set();
      this.listeners.set(userId, set);
    }
    set.add(listener);
    // Ensure client is connected when user opens SSE stream
    void this.ensureClient(userId).catch(() => {});

    return () => {
      const current = this.listeners.get(userId);
      if (!current) return;
      current.delete(listener);
      if (current.size === 0) {
        this.listeners.delete(userId);
      }
    };
  }

  async getStatus(userId: string): Promise<TelegramBridgeStatus> {
    const apiConfigured = this.isApiConfigured();
    if (!apiConfigured) {
      return { apiConfigured: false, connected: false, account: null };
    }
    const stored = await this.store.get(userId);
    if (!stored) {
      return { apiConfigured: true, connected: false, account: null };
    }
    return {
      apiConfigured: true,
      connected: true,
      account: stored.account,
    };
  }

  async startAuth(userId: string, rawPhone: string): Promise<{ sent: true; phone: string; deliveryHint: string }> {
    const creds = this.getApiCredentials();
    if (!creds) {
      throw Object.assign(new Error('TELEGRAM_API_ID и TELEGRAM_API_HASH не настроены на сервере.'), { status: 503 });
    }
    const phone = rawPhone.replace(/[^\d+]/g, '').trim();
    if (phone.length < 8) {
      throw Object.assign(new Error('Введите корректный номер телефона в международном формате (+7...).'), { status: 400 });
    }

    // Clean previous pending auth for this user
    const old = this.pendingAuth.get(userId);
    if (old) {
      this.pendingAuth.delete(userId);
      void old.client.disconnect().catch(() => {});
    }

    const client = this.createClient('');
    try {
      await client.connect();
      const result = await client.invoke(
        new Api.auth.SendCode({
          phoneNumber: phone,
          apiId: creds.apiId,
          apiHash: creds.apiHash,
          settings: new Api.CodeSettings({}),
        })
      );

      const phoneCodeHash = 'phoneCodeHash' in result ? String(result.phoneCodeHash) : '';
      if (!phoneCodeHash) {
        throw new Error('Telegram не вернул phoneCodeHash.');
      }

      const typeName = 'type' in result && result.type ? result.type.className : '';
      let deliveryHint = 'Код отправлен в служебный чат Telegram (внутри приложения). Если не пришёл — войдите по QR-коду!';
      if (/SentCodeTypeSms/i.test(typeName)) {
        deliveryHint = 'Код отправлен по SMS на ваш номер.';
      } else if (/SentCodeTypeEmail/i.test(typeName)) {
        deliveryHint = 'Код отправлен на привязанный email.';
      } else if (/SentCodeTypeCall/i.test(typeName)) {
        deliveryHint = 'Telegram позвонит на ваш номер для подтверждения.';
      }

      this.pendingAuth.set(userId, {
        client,
        phone,
        phoneCodeHash,
        createdAt: Date.now(),
      });

      return { sent: true, phone, deliveryHint };
    } catch (err) {
      void client.disconnect().catch(() => {});
      const norm = normalizeTelegramError(err);
      throw Object.assign(new Error(norm.message), { status: norm.status, code: norm.code });
    }
  }

  private async finalizeAuthorizedClient(
    userId: string,
    client: TelegramClient,
    fallbackPhone?: string
  ): Promise<TelegramAccountMeta> {
    const me = (await client.getMe()) as Api.User;
    const meta = getEntityDisplayName(me);
    const account: TelegramAccountMeta = {
      id: String(me.id),
      name: meta.title,
      username: meta.username,
      phone: me.phone ? `+${me.phone.replace(/^\+/, '')}` : fallbackPhone || null,
    };
    const savedSession = (client.session as StringSession).save();
    const sessionString = typeof savedSession === 'string' ? savedSession : '';

    await this.store.save({
      userId,
      sessionString,
      account,
      updatedAt: new Date().toISOString(),
    });

    const existing = this.clients.get(userId);
    if (existing && existing.client !== client) {
      void existing.client.disconnect().catch(() => {});
    }
    this.attachRealtimeHandler(userId, client);
    this.clients.set(userId, { client, account, lastUsedAt: Date.now() });
    return account;
  }

  private async buildQrDataUrl(tokenBuf: Buffer): Promise<string> {
    const b64url = tokenBuf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
    const loginUrl = `tg://login?token=${b64url}`;
    return QRCode.toDataURL(loginUrl, {
      width: 240,
      margin: 2,
      color: { dark: '#0b0c0e', light: '#ffffff' },
    });
  }

  async startQrAuth(userId: string): Promise<{ qrDataUrl: string; expiresAt: string }> {
    const creds = this.getApiCredentials();
    if (!creds) {
      throw Object.assign(new Error('TELEGRAM_API_ID и TELEGRAM_API_HASH не настроены на сервере.'), { status: 503 });
    }

    const old = this.pendingQr.get(userId);
    if (old) {
      this.pendingQr.delete(userId);
      void old.client.disconnect().catch(() => {});
    }

    const client = this.createClient('');
    try {
      await client.connect();
      const res = await client.invoke(
        new Api.auth.ExportLoginToken({
          apiId: creds.apiId,
          apiHash: creds.apiHash,
          exceptIds: [],
        })
      );

      if (res instanceof Api.auth.LoginToken) {
        const qrDataUrl = await this.buildQrDataUrl(Buffer.from(res.token));
        this.pendingQr.set(userId, { client, createdAt: Date.now() });
        return {
          qrDataUrl,
          expiresAt: new Date(res.expires * 1000).toISOString(),
        };
      }

      throw new Error('Неожиданный ответ Telegram при генерации QR-кода.');
    } catch (err) {
      void client.disconnect().catch(() => {});
      const norm = normalizeTelegramError(err);
      throw Object.assign(new Error(norm.message), { status: norm.status, code: norm.code });
    }
  }

  async pollQrAuth(
    userId: string,
    password?: string
  ): Promise<{
    status: 'pending' | 'connected' | 'password_required' | 'expired';
    qrDataUrl?: string;
    expiresAt?: string;
    account?: TelegramAccountMeta;
  }> {
    const creds = this.getApiCredentials();
    if (!creds) {
      throw Object.assign(new Error('TELEGRAM_API_ID и TELEGRAM_API_HASH не настроены на сервере.'), { status: 503 });
    }

    const pending = this.pendingQr.get(userId);
    if (!pending || Date.now() - pending.createdAt > 5 * 60_000) {
      if (pending) {
        this.pendingQr.delete(userId);
        void pending.client.disconnect().catch(() => {});
      }
      return { status: 'expired' };
    }

    const { client } = pending;
    try {
      if (password && password.trim()) {
        const pwdInfo = await client.invoke(new Api.account.GetPassword());
        const srp = await computeCheck(pwdInfo, password.trim());
        await client.invoke(new Api.auth.CheckPassword({ password: srp }));
        this.pendingQr.delete(userId);
        const account = await this.finalizeAuthorizedClient(userId, client);
        return { status: 'connected', account };
      }

      let res: Api.auth.TypeLoginToken;
      try {
        res = await client.invoke(
          new Api.auth.ExportLoginToken({
            apiId: creds.apiId,
            apiHash: creds.apiHash,
            exceptIds: [],
          })
        );
      } catch (e) {
        const norm = normalizeTelegramError(e);
        if (norm.code === 'SESSION_PASSWORD_NEEDED') {
          return { status: 'password_required' };
        }
        throw e;
      }

      if (res instanceof Api.auth.LoginTokenMigrateTo) {
        await client._switchDC(res.dcId);
        try {
          res = await client.invoke(new Api.auth.ImportLoginToken({ token: res.token }));
        } catch (e) {
          const norm = normalizeTelegramError(e);
          if (norm.code === 'SESSION_PASSWORD_NEEDED') {
            return { status: 'password_required' };
          }
          throw e;
        }
      }

      if (res instanceof Api.auth.LoginTokenSuccess) {
        this.pendingQr.delete(userId);
        const account = await this.finalizeAuthorizedClient(userId, client);
        return { status: 'connected', account };
      }

      if (res instanceof Api.auth.LoginToken) {
        const qrDataUrl = await this.buildQrDataUrl(Buffer.from(res.token));
        return {
          status: 'pending',
          qrDataUrl,
          expiresAt: new Date(res.expires * 1000).toISOString(),
        };
      }

      return { status: 'pending' };
    } catch (err) {
      const norm = normalizeTelegramError(err);
      throw Object.assign(new Error(norm.message), { status: norm.status, code: norm.code });
    }
  }

  async verifyAuth(
    userId: string,
    rawCode: string,
    password?: string
  ): Promise<{ connected: boolean; needsPassword?: boolean; account?: TelegramAccountMeta }> {
    const pendingQr = this.pendingQr.get(userId);
    if (pendingQr) {
      this.pendingQr.delete(userId);
      void pendingQr.client.disconnect().catch(() => {});
    }
    const pending = this.pendingAuth.get(userId);
    if (!pending || Date.now() - pending.createdAt > 10 * 60_000) {
      this.pendingAuth.delete(userId);
      throw Object.assign(new Error('Сессия входа истекла. Запросите код заново.'), { status: 400 });
    }

    const { client, phone, phoneCodeHash } = pending;
    const code = rawCode.replace(/\s+/g, '').trim();

    try {
      let authorized = false;

      if (password && password.trim()) {
        // Complete 2FA cloud password step
        const pwdInfo = await client.invoke(new Api.account.GetPassword());
        const srp = await computeCheck(pwdInfo, password.trim());
        await client.invoke(new Api.auth.CheckPassword({ password: srp }));
        authorized = true;
      } else {
        try {
          await client.invoke(
            new Api.auth.SignIn({
              phoneNumber: phone,
              phoneCodeHash,
              phoneCode: code,
            })
          );
          authorized = true;
        } catch (signInErr) {
          const norm = normalizeTelegramError(signInErr);
          if (norm.code === 'SESSION_PASSWORD_NEEDED') {
            return { connected: false, needsPassword: true };
          }
          throw signInErr;
        }
      }

      if (!authorized) {
        return { connected: false, needsPassword: true };
      }

      const me = (await client.getMe()) as Api.User;
      const meta = getEntityDisplayName(me);
      const account: TelegramAccountMeta = {
        id: String(me.id),
        name: meta.title,
        username: meta.username,
        phone: me.phone ? `+${me.phone.replace(/^\+/, '')}` : phone,
      };
      const savedSession = (client.session as StringSession).save();
      const sessionString = typeof savedSession === 'string' ? savedSession : '';

      await this.store.save({
        userId,
        sessionString,
        account,
        updatedAt: new Date().toISOString(),
      });

      this.pendingAuth.delete(userId);
      const existing = this.clients.get(userId);
      if (existing) {
        void existing.client.disconnect().catch(() => {});
      }
      this.attachRealtimeHandler(userId, client);
      this.clients.set(userId, { client, account, lastUsedAt: Date.now() });

      return { connected: true, account };
    } catch (err) {
      const norm = normalizeTelegramError(err);
      throw Object.assign(new Error(norm.message), { status: norm.status, code: norm.code });
    }
  }

  private async ensureClient(userId: string): Promise<ActiveClientEntry> {
    const active = this.clients.get(userId);
    if (active) {
      active.lastUsedAt = Date.now();
      if (!active.client.connected) {
        await active.client.connect();
      }
      return active;
    }

    const stored = await this.store.get(userId);
    if (!stored) {
      throw Object.assign(new Error('Telegram не подключён. Войдите по номеру телефона и коду.'), { status: 401 });
    }

    const client = this.createClient(stored.sessionString);
    try {
      await client.connect();
      const authorized = await client.checkAuthorization();
      if (!authorized) {
        await this.store.remove(userId);
        void client.disconnect().catch(() => {});
        throw Object.assign(new Error('Сессия Telegram истекла. Подключите аккаунт заново.'), { status: 401 });
      }
      this.attachRealtimeHandler(userId, client);
      const entry: ActiveClientEntry = { client, account: stored.account, lastUsedAt: Date.now() };
      this.clients.set(userId, entry);
      return entry;
    } catch (err) {
      void client.disconnect().catch(() => {});
      const norm = normalizeTelegramError(err);
      if (norm.code === 'SESSION_REVOKED') {
        await this.store.remove(userId);
      }
      throw Object.assign(new Error(norm.message), { status: norm.status, code: norm.code });
    }
  }

  async disconnect(userId: string): Promise<void> {
    const pendingQr = this.pendingQr.get(userId);
    if (pendingQr) {
      this.pendingQr.delete(userId);
      void pendingQr.client.disconnect().catch(() => {});
    }
    const pending = this.pendingAuth.get(userId);
    if (pending) {
      this.pendingAuth.delete(userId);
      void pending.client.disconnect().catch(() => {});
    }
    const active = this.clients.get(userId);
    if (active) {
      this.clients.delete(userId);
      try {
        await active.client.invoke(new Api.auth.LogOut());
      } catch {
        // ignore logout error if session already revoked
      }
      void active.client.disconnect().catch(() => {});
    }
    await this.store.remove(userId);
  }

  async listDialogs(
    userId: string,
    filter: 'all' | 'users' | 'groups' | 'bots' | 'channels' = 'all',
    limit = 45
  ): Promise<TelegramDialogSummary[]> {
    const { client } = await this.ensureClient(userId);
    try {
      const dialogs = await client.getDialogs({ limit: Math.min(Math.max(limit, 10), 80) });
      const mapped: TelegramDialogSummary[] = [];

      for (const d of dialogs) {
        if (!d.entity || d.id === undefined) continue;
        const meta = getEntityDisplayName(d.entity);
        if (filter === 'users' && meta.type !== 'user') continue;
        if (filter === 'groups' && meta.type !== 'group') continue;
        if (filter === 'bots' && meta.type !== 'bot') continue;
        if (filter === 'channels' && meta.type !== 'channel') continue;

        const msg = d.message;
        const dateObj = msg?.date ? new Date(msg.date * 1000) : null;
        let preview = msg?.message?.trim() || '';
        if (!preview && msg?.media) {
          const mediaInfo = extractMediaInfo(String(d.id), msg);
          if (mediaInfo?.kind === 'photo') preview = '📷 Фото';
          else if (mediaInfo?.kind === 'video') preview = '🎬 Видео';
          else if (mediaInfo?.kind === 'voice') preview = '🎤 Голосовое';
          else if (mediaInfo?.kind === 'sticker') preview = '✨ Стикер';
          else preview = '📎 Файл';
        }

        const hasAvatar = Boolean(
          'photo' in d.entity &&
            d.entity.photo &&
            !(d.entity.photo instanceof Api.ChatPhotoEmpty) &&
            !(d.entity.photo instanceof Api.UserProfilePhotoEmpty)
        );

        mapped.push({
          id: String(d.id),
          type: meta.type,
          title: meta.title,
          username: meta.username,
          unreadCount: Number(d.unreadCount || 0),
          lastMessageText: preview || 'Нет сообщений',
          lastMessageAt: dateObj ? dateObj.toISOString() : null,
          timeLabel: dateObj ? formatTimeLabel(dateObj) : '',
          pinned: Boolean(d.pinned),
          hasAvatar,
        });
      }

      return mapped;
    } catch (err) {
      const norm = normalizeTelegramError(err);
      throw Object.assign(new Error(norm.message), { status: norm.status, code: norm.code });
    }
  }

  async getMessages(userId: string, peerId: string, limit = 40): Promise<TelegramChatMessage[]> {
    const { client } = await this.ensureClient(userId);
    try {
      const entity = await client.getInputEntity(peerId);
      const rawMessages = await client.getMessages(entity, { limit: Math.min(Math.max(limit, 5), 80) });
      const items: TelegramChatMessage[] = [];

      for (const msg of [...rawMessages].reverse()) {
        if (!(msg instanceof Api.Message)) continue;
        const dateObj = msg.date ? new Date(msg.date * 1000) : new Date();
        let senderName = msg.out ? 'Вы' : 'Собеседник';
        if (msg.sender) {
          senderName = getEntityDisplayName(msg.sender).title;
        }
        items.push({
          id: msg.id,
          peerId,
          direction: msg.out ? 'out' : 'in',
          senderName,
          text: msg.message || '',
          media: extractMediaInfo(peerId, msg),
          createdAt: dateObj.toISOString(),
          timeLabel: formatTimeLabel(dateObj),
        });
      }

      return items;
    } catch (err) {
      const norm = normalizeTelegramError(err);
      throw Object.assign(new Error(norm.message), { status: norm.status, code: norm.code });
    }
  }

  async sendMessage(userId: string, peerId: string, text: string): Promise<TelegramChatMessage> {
    const { client, account } = await this.ensureClient(userId);
    try {
      const entity = await client.getInputEntity(peerId);
      const sent = await client.sendMessage(entity, { message: text });
      const dateObj = sent.date ? new Date(sent.date * 1000) : new Date();
      return {
        id: sent.id,
        peerId,
        direction: 'out',
        senderName: account.name || 'Вы',
        text: sent.message || text,
        media: null,
        createdAt: dateObj.toISOString(),
        timeLabel: formatTimeLabel(dateObj),
      };
    } catch (err) {
      const norm = normalizeTelegramError(err);
      throw Object.assign(new Error(norm.message), { status: norm.status, code: norm.code });
    }
  }

  private setCache(key: string, value: CachedBinary): void {
    this.mediaCache.set(key, value);
    if (this.mediaCache.size > 50) {
      const oldest = this.mediaCache.keys().next().value;
      if (oldest) this.mediaCache.delete(oldest);
    }
  }

  async downloadMedia(userId: string, peerId: string, messageId: number): Promise<CachedBinary | null> {
    const cacheKey = `media:${userId}:${peerId}:${messageId}`;
    const cached = this.mediaCache.get(cacheKey);
    if (cached) return cached;

    const { client } = await this.ensureClient(userId);
    try {
      const entity = await client.getInputEntity(peerId);
      const msgs = await client.getMessages(entity, { ids: [messageId] });
      const msg = msgs[0];
      if (!(msg instanceof Api.Message) || !msg.media) return null;

      const info = extractMediaInfo(peerId, msg);
      if (info?.sizeBytes && info.sizeBytes > 15 * 1024 * 1024) {
        throw Object.assign(new Error('Файл слишком большой для предпросмотра (>15 МБ).'), { status: 413 });
      }

      const raw = await client.downloadMedia(msg, {});
      if (!raw) return null;
      const buffer = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
      const entry: CachedBinary = {
        buffer,
        mimeType: info?.mimeType || 'application/octet-stream',
        fileName: info?.fileName || undefined,
      };
      this.setCache(cacheKey, entry);
      return entry;
    } catch (err) {
      const norm = normalizeTelegramError(err);
      throw Object.assign(new Error(norm.message), { status: norm.status, code: norm.code });
    }
  }

  async downloadAvatar(userId: string, peerId: string): Promise<CachedBinary | null> {
    const cacheKey = `avatar:${userId}:${peerId}`;
    const cached = this.mediaCache.get(cacheKey);
    if (cached) return cached;

    const { client } = await this.ensureClient(userId);
    try {
      const entity = await client.getInputEntity(peerId);
      const raw = await client.downloadProfilePhoto(entity, { isBig: false });
      if (!raw || (Buffer.isBuffer(raw) && raw.length === 0)) return null;
      const buffer = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
      const entry: CachedBinary = { buffer, mimeType: 'image/jpeg' };
      this.setCache(cacheKey, entry);
      return entry;
    } catch {
      return null;
    }
  }

  async dispose(): Promise<void> {
    for (const [, q] of this.pendingQr) {
      void q.client.disconnect().catch(() => {});
    }
    this.pendingQr.clear();
    for (const [, p] of this.pendingAuth) {
      void p.client.disconnect().catch(() => {});
    }
    this.pendingAuth.clear();
    for (const [, c] of this.clients) {
      void c.client.disconnect().catch(() => {});
    }
    this.clients.clear();
  }
}
