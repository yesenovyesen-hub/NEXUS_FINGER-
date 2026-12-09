import crypto from 'node:crypto';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import multer from 'multer';
import { unzipSync } from 'fflate';
import { z } from 'zod';
import {
  createAuthMiddleware,
  getOrgRole,
  hashPassword,
  hasRoleAtLeast,
  signToken,
  verifyPassword,
  verifyToken,
  type AuthenticatedRequest,
} from './auth/authService.js';
import type { NexusStore } from './db/store.js';
import type { RealtimeHub } from './realtime/wsHub.js';
import { TransferService } from './services/transferService.js';
import {
  isAnimatedWebpBuffer,
  isValidWebpBuffer,
  parseVideoDurationSeconds,
  type MediaStorageAdapter,
} from './storage/mediaStorage.js';
import { WhatsAppBusinessClient } from './whatsapp/whatsappClient.js';
import { AiSupportService } from './support/aiSupportService.js';
import { SupportStore } from './support/supportStore.js';
import { TelegramSessionStore } from './telegram/telegramSessionStore.js';
import { TelegramBridgeService } from './telegram/telegramBridgeService.js';
import { WebPushService } from './push/webPushService.js';
import { verifyGoogleIdToken, type VerifiedGoogleIdentity } from './auth/googleAuth.js';
import type { BroadcastRecipient, Conversation, MediaAttachment, Message, Sticker } from './types.js';
import { isReactionEmoji, parsePreferencesPatch } from './interactionPreferences.js';

const MAX_VIDEO_SECONDS = Number(process.env.MEDIA_MAX_VIDEO_SECONDS || 20);
const MAX_UPLOAD_BYTES = Number(process.env.MEDIA_MAX_UPLOAD_MB || 25) * 1024 * 1024;
const MAX_ANIMATED_STICKER_SECONDS = 3.5;
const MAX_STICKER_BYTES = 550 * 1024; // 550 KB (WhatsApp animated sticker spec is 500 KB)

const ALLOWED_IMAGE_MIME = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml']);
const ALLOWED_VIDEO_MIME = new Set(['video/mp4', 'video/webm', 'video/quicktime', 'video/ogg', 'video/x-matroska']);
const ALLOWED_AUDIO_MIME = new Set([
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/aac',
]);
const ALLOWED_DOC_MIME = new Set([
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/zip',
  'application/octet-stream',
]);

function nowTimeLabel(): string {
  return new Date().toTimeString().slice(0, 5);
}

function sanitizeUser(u: { passwordHash?: string; [k: string]: unknown }) {
  const { passwordHash: _, ...rest } = u;
  return rest;
}

export interface NexusAppContext {
  app: express.Express;
  store: NexusStore;
  hub: RealtimeHub;
  storage: MediaStorageAdapter;
  transfers: TransferService;
  whatsapp: WhatsAppBusinessClient;
  aiSupport: AiSupportService;
  telegramBridge: TelegramBridgeService;
}

export function createNexusApp(deps: {
  store: NexusStore;
  hub: RealtimeHub;
  storage: MediaStorageAdapter;
  whatsapp?: WhatsAppBusinessClient;
  aiSupport?: AiSupportService;
  telegramBridge?: TelegramBridgeService;
  verifyGoogleToken?: (idToken: string, expectedClientId: string) => Promise<VerifiedGoogleIdentity>;
}): NexusAppContext {
  const { store, hub, storage } = deps;
  const whatsapp = deps.whatsapp ?? new WhatsAppBusinessClient();
  const supportStore = new SupportStore(store.getPgPool());
  const aiSupport = deps.aiSupport ?? new AiSupportService({ supportStore });
  const telegramSessionStore = new TelegramSessionStore(store.getPgPool());
  const telegramBridge = deps.telegramBridge ?? new TelegramBridgeService(telegramSessionStore);
  const webPush = new WebPushService(store);
  const transfers = new TransferService(store, hub);
  const googleVerifier = deps.verifyGoogleToken ?? verifyGoogleIdToken;
  const app = express();

  const corsOrigins = (process.env.CORS_ORIGIN || 'http://127.0.0.1:5174,http://localhost:5174')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin || corsOrigins.includes(origin) || (process.env.NODE_ENV !== 'production' && (origin.startsWith('http://127.0.0.1:') || origin.startsWith('http://localhost:')))) {
          cb(null, true);
        } else {
          cb(null, false);
        }
      },
      credentials: true,
    })
  );

  app.use(
    express.json({
      limit: '6mb',
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
      },
    })
  );

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_UPLOAD_BYTES },
  });

  const requireAuth = createAuthMiddleware(store);

  const authRateHits = new Map<string, number[]>();
  const checkAuthRateLimit = (req: express.Request, res: express.Response): boolean => {
    if (process.env.NODE_ENV === 'test') return true;
    const ip = (req.headers['x-forwarded-for']?.toString().split(',')[0] || req.socket.remoteAddress || 'unknown').trim();
    const now = Date.now();
    const windowMs = 5 * 60_000;
    const recent = (authRateHits.get(ip) || []).filter((ts) => now - ts < windowMs);
    if (recent.length >= 25) {
      res.status(429).json({ error: 'Слишком много попыток входа. Подождите пару минут и попробуйте снова.' });
      return false;
    }
    recent.push(now);
    authRateHits.set(ip, recent);
    return true;
  };

  const makeInitials = (name: string): string => {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    return name.trim().slice(0, 2).toUpperCase() || 'NX';
  };

  const buildLastMessageSummary = (conv: Conversation, viewerUserId: string) => {
    const msgs = store.getMessagesForConversation(conv.id);
    const lastNonSys = [...msgs].reverse().find((m) => m.direction !== 'sys');
    if (!lastNonSys) {
      return {
        lastMessagePreview: '',
        lastMessageDirection: null as 'in' | 'out' | null,
        lastMessageDeliveryStatus: null as Message['deliveryStatus'] | null,
        lastMessageDeleted: false,
      };
    }

    const isGroupConv = conv.channelType === 'group' || conv.isGroup;
    const isPeerOrGroup = conv.channelType === 'direct' || isGroupConv;
    const direction: 'in' | 'out' =
      isPeerOrGroup && lastNonSys.senderUserId
        ? (lastNonSys.senderUserId === viewerUserId ? 'out' : 'in')
        : (lastNonSys.direction === 'out' ? 'out' : 'in');

    let previewText = '';
    if (lastNonSys.deletedAt) previewText = 'Сообщение удалено';
    else if (lastNonSys.videoNote) previewText = 'Видеокружок';
    else if (lastNonSys.voice) previewText = 'Голосовое сообщение';
    else if (lastNonSys.stickerUrl) previewText = 'Стикер';
    else if (lastNonSys.attachment?.kind === 'video') previewText = 'Видео';
    else if (lastNonSys.attachment?.kind === 'image') previewText = 'Фото';
    else if (lastNonSys.attachment?.kind === 'document') previewText = `Файл: ${lastNonSys.attachment.fileName}`;
    else previewText = lastNonSys.text;

    if (isGroupConv && direction === 'in' && !lastNonSys.deletedAt) {
      const sender = lastNonSys.senderUserId ? store.getUserById(lastNonSys.senderUserId) : undefined;
      const senderLabel = sender?.name || lastNonSys.senderName;
      if (senderLabel) {
        previewText = `${senderLabel}: ${previewText}`;
      }
    }

    return {
      lastMessagePreview: previewText,
      lastMessageDirection: direction,
      lastMessageDeliveryStatus: lastNonSys.deliveryStatus ?? null,
      lastMessageDeleted: Boolean(lastNonSys.deletedAt),
    };
  };

  const serializeConversationForUser = (conv: Conversation, viewerUserId: string) => {
    const isPeerChat = conv.channelType === 'direct' || conv.channelType === 'group';
    const unreadCount = isPeerChat ? (conv.unreadByUser?.[viewerUserId] ?? 0) : conv.unreadCount;
    const lastSummary = buildLastMessageSummary(conv, viewerUserId);

    if (conv.channelType === 'direct' && Array.isArray(conv.participantIds)) {
      const peerId = conv.participantIds.find((id) => id !== viewerUserId) ?? conv.participantIds[0];
      const peer = peerId ? store.getUserById(peerId) : undefined;
      if (peer) {
        const handle = peer.username ? `@${peer.username}` : peer.email;
        return {
          ...conv,
          name: peer.name,
          phone: handle,
          kind: peer.username ? `@${peer.username}` : 'Личный чат',
          unreadCount,
          peerUserId: peer.id,
          peerUsername: peer.username ?? null,
          peerAvatarUrl: peer.avatarUrl ?? null,
          peerOnline: hub.isUserOnline(peer.id),
          peerLastSeenAt: peer.lastSeenAt ?? null,
          ...lastSummary,
        };
      }
    }

    const onlineCount =
      conv.channelType === 'group' && Array.isArray(conv.participantIds)
        ? conv.participantIds.filter((uid) => hub.isUserOnline(uid)).length
        : undefined;

    return {
      ...conv,
      unreadCount,
      ...lastSummary,
      ...(conv.channelType === 'group' && Array.isArray(conv.participantIds)
        ? {
            memberCount: conv.participantIds.length,
            onlineCount,
            adminUserIds: conv.adminUserIds || [],
            avatarUrl: conv.avatarUrl ?? null,
            description: conv.description ?? '',
          }
        : {}),
    };
  };

  const serializeMessageForUser = <T extends Message>(msg: T, conv: Conversation, viewerUserId: string): T => {
    if (msg.direction === 'sys') return msg;
    const isGroupConv = conv.channelType === 'group' || conv.isGroup;
    const isPeerOrGroup = conv.channelType === 'direct' || isGroupConv;
    if (!isPeerOrGroup) return msg;

    const sender = msg.senderUserId ? store.getUserById(msg.senderUserId) : undefined;
    const resolvedDirection: 'in' | 'out' = msg.senderUserId
      ? (msg.senderUserId === viewerUserId ? 'out' : 'in')
      : msg.direction;
    const resolvedSenderName = sender?.name || msg.senderName || (resolvedDirection === 'in' ? conv.name : undefined);

    return {
      ...msg,
      direction: resolvedDirection,
      ...(isGroupConv
        ? {
            senderName: resolvedSenderName ?? null,
            senderAvatarUrl: sender?.avatarUrl ?? msg.senderAvatarUrl ?? null,
            senderInitials:
              sender?.avatarInitials ||
              msg.senderInitials ||
              (resolvedSenderName ? makeInitials(resolvedSenderName) : null),
          }
        : {}),
    };
  };

  const broadcastConversationEvent = (
    conv: Conversation,
    type: 'message:new' | 'message:updated' | 'message:reaction' | 'conversation:updated',
    payload: unknown
  ) => {
    if ((conv.channelType === 'direct' || conv.channelType === 'group') && Array.isArray(conv.participantIds)) {
      hub.broadcastToUsers(conv.participantIds, type, payload, conv.organizationId);
    } else {
      hub.broadcastToOrg(conv.organizationId, type, payload);
    }
  };

  // ===========================================================================
  // 1. Health & Integration Status
  // ===========================================================================
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'nexus-2.0-backend',
      timestamp: new Date().toISOString(),
      database: {
        mode: store.persistenceMode === 'postgres' ? 'postgresql' : 'local_persistent_json',
        migrationsReady: true,
      },
      storage: {
        driver: storage.driver,
        maxVideoSeconds: MAX_VIDEO_SECONDS,
      },
      whatsapp: whatsapp.getStatus(),
    });
  });

  // ===========================================================================
  // 2. Authentication & Public User Discovery
  // ===========================================================================
  const getGoogleClientId = () => (process.env.GOOGLE_CLIENT_ID || '').trim();

  const generateUniqueUsername = (email: string): string => {
    const rawPrefix = (email.split('@')[0] || 'user').toLowerCase().replace(/[^a-z0-9_]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');
    let base = rawPrefix.slice(0, 18);
    if (base.length < 3) base = `user_${base || 'nx'}`;
    if (!store.getUserByUsername(base)) return base;
    for (let i = 0; i < 20; i++) {
      const candidate = `${base.slice(0, 18)}_${Math.floor(100 + Math.random() * 8999)}`;
      if (!store.getUserByUsername(candidate)) return candidate;
    }
    return `user_${crypto.randomBytes(3).toString('hex')}`;
  };

  app.get('/api/auth/providers', (_req, res) => {
    const clientId = getGoogleClientId();
    res.json({
      google: {
        enabled: Boolean(clientId),
        clientId: clientId || null,
      },
    });
  });

  app.post('/api/auth/google', async (req, res) => {
    if (!checkAuthRateLimit(req, res)) return;
    const clientId = getGoogleClientId();
    if (!clientId) {
      res.status(503).json({ error: 'Вход через Google не настроен на сервере (не задан GOOGLE_CLIENT_ID).' });
      return;
    }
    const credential = typeof req.body?.credential === 'string' ? req.body.credential.trim() : '';
    if (!credential) {
      res.status(400).json({ error: 'Не передан токен Google.' });
      return;
    }

    let identity: VerifiedGoogleIdentity;
    try {
      identity = await googleVerifier(credential, clientId);
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Не удалось проверить вход через Google.' });
      return;
    }

    const nowIso = new Date().toISOString();
    let user = store.getUserByGoogleSub(identity.sub) || store.getUserByEmail(identity.email);
    let isNewUser = false;

    if (user) {
      store.updateUser(user.id, {
        googleSub: identity.sub,
        ...(identity.picture ? { avatarUrl: identity.picture } : {}),
        lastSeenAt: nowIso,
      });
      user = store.getUserById(user.id)!;
    } else {
      isNewUser = true;
      const isFirstUser = store.getUsers().length === 0;
      const username = generateUniqueUsername(identity.email);
      user = {
        id: `u_${crypto.randomUUID().slice(0, 10)}`,
        email: identity.email,
        username,
        name: identity.name,
        bio: '',
        googleSub: identity.sub,
        avatarUrl: identity.picture,
        passwordHash: hashPassword(crypto.randomBytes(32).toString('hex')),
        globalRole: (isFirstUser ? 'admin' : 'employee') as 'admin' | 'employee',
        avatarInitials: makeInitials(identity.name),
        lastSeenAt: nowIso,
        createdAt: nowIso,
      };
      store.addUser(user);
    }

    const defaultOrg = store.getOrganizationById('org_nexus') || store.getAllOrganizations(false)[0];
    if (defaultOrg && !store.getMembership(defaultOrg.id, user.id)) {
      store.addMembership({
        id: `mem_${crypto.randomUUID().slice(0, 10)}`,
        organizationId: defaultOrg.id,
        userId: user.id,
        role: user.globalRole === 'admin' ? 'admin' : 'employee',
        createdAt: nowIso,
      });
    }

    await store.flush();

    const token = signToken(user);
    const prefs = store.getUserPreferences(user.id);
    res.status(isNewUser ? 201 : 200).json({
      token,
      user: sanitizeUser(user as unknown as Record<string, unknown>),
      preferences: prefs,
      whatsapp: whatsapp.getStatus(),
      isNewUser,
    });
  });

  app.patch('/api/auth/profile', requireAuth, async (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      name: z.string().trim().min(2, 'Имя минимум 2 символа.').max(60).optional(),
      username: z
        .string()
        .trim()
        .transform((v) => v.replace(/^@/, '').toLowerCase())
        .refine((v) => /^[a-z0-9_]{3,24}$/.test(v), 'Юзернейм: от 3 до 24 символов (латиница, цифры, _).')
        .optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Некорректные данные профиля.' });
      return;
    }

    const me = req.user!;
    if (parsed.data.username && parsed.data.username !== me.username?.toLowerCase()) {
      const taken = store.getUserByUsername(parsed.data.username);
      if (taken && taken.id !== me.id) {
        res.status(409).json({ error: `Юзернейм @${parsed.data.username} уже занят.` });
        return;
      }
    }

    const updated = store.updateUser(me.id, {
      ...(parsed.data.name ? { name: parsed.data.name, avatarInitials: makeInitials(parsed.data.name) } : {}),
      ...(parsed.data.username ? { username: parsed.data.username } : {}),
    });
    await store.flush();
    res.json({ user: sanitizeUser((updated || me) as unknown as Record<string, unknown>) });
  });

  app.post('/api/auth/avatar', requireAuth, upload.single('file'), async (req: AuthenticatedRequest, res) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Выберите изображение для аватара.' });
      return;
    }
    const baseMime = (file.mimetype || '').split(';')[0].trim().toLowerCase();
    if (!ALLOWED_IMAGE_MIME.has(baseMime) || baseMime === 'image/svg+xml') {
      res.status(400).json({ error: 'Поддерживаются только PNG, JPEG, WebP или GIF.' });
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      res.status(400).json({ error: 'Размер фото профиля не должен превышать 5 МБ.' });
      return;
    }

    const me = req.user!;
    const myOrgs = store.getOrganizationsForUser(me.id, false);
    const orgId = store.getOrganizationById('org_nexus')?.id || myOrgs[0]?.id || 'org_nexus';
    const ext = path.extname(file.originalname) || '.png';
    const stored = await storage.put(file.buffer, ext, baseMime);
    const mediaId = `med_${crypto.randomUUID().slice(0, 12)}`;
    const nowIso = new Date().toISOString();

    store.addMedia({
      id: mediaId,
      organizationId: orgId,
      uploadedByUserId: me.id,
      kind: 'image',
      fileName: `avatar-${me.id}${ext}`,
      mimeType: baseMime,
      sizeBytes: stored.sizeBytes,
      storageDriver: stored.storageDriver,
      storageKey: stored.storageKey,
      url: `/api/media/${mediaId}`,
      createdAt: nowIso,
    });

    const updated = store.updateUser(me.id, { avatarUrl: `/api/media/${mediaId}` });
    await store.flush();
    res.status(201).json({ user: sanitizeUser((updated || me) as unknown as Record<string, unknown>) });
  });

  app.get('/api/auth/demo-users', (_req, res) => {
    if (process.env.NODE_ENV === 'production') { res.status(404).json({ error: 'Demo login disabled' }); return; }
    res.json({
      users: store.getUsers().map((u) => ({
        ...sanitizeUser(u as unknown as Record<string, unknown>),
        organizationIds: store.getMembershipsForUser(u.id).map((m) => m.organizationId),
      })),
    });
  });

  app.post('/api/auth/register', async (req, res) => {
    if (!checkAuthRateLimit(req, res)) return;
    const schema = z.object({
      name: z.string().trim().min(2, 'Имя должно содержать минимум 2 символа.').max(60),
      username: z
        .string()
        .trim()
        .transform((v) => v.replace(/^@/, '').toLowerCase())
        .refine((v) => /^[a-z0-9_]{3,24}$/.test(v), 'Юзернейм: от 3 до 24 символов (латиница, цифры, _).'),
      email: z.string().trim().email('Введите корректный email.').transform((v) => v.toLowerCase()),
      password: z.string().min(8, 'Пароль должен быть не короче 8 символов.').max(128),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message || 'Некорректные данные регистрации.';
      res.status(400).json({ error: firstIssue });
      return;
    }

    if (store.getUserByEmail(parsed.data.email)) {
      res.status(409).json({ error: 'Аккаунт с таким email уже существует.' });
      return;
    }
    if (store.getUserByUsername(parsed.data.username)) {
      res.status(409).json({ error: `Юзернейм @${parsed.data.username} уже занят.` });
      return;
    }

    const nowIso = new Date().toISOString();
    const isFirstUser = store.getUsers().length === 0;
    const user = {
      id: `u_${crypto.randomUUID().slice(0, 10)}`,
      email: parsed.data.email,
      username: parsed.data.username,
      name: parsed.data.name,
      bio: '',
      passwordHash: hashPassword(parsed.data.password),
      globalRole: (isFirstUser ? 'admin' : 'employee') as 'admin' | 'employee',
      avatarInitials: makeInitials(parsed.data.name),
      lastSeenAt: nowIso,
      createdAt: nowIso,
    };

    store.addUser(user);

    // Ensure user belongs to the primary shared NEXUS messenger workspace
    const defaultOrg = store.getOrganizationById('org_nexus') || store.getAllOrganizations(false)[0];
    if (defaultOrg) {
      store.addMembership({
        id: `mem_${crypto.randomUUID().slice(0, 10)}`,
        organizationId: defaultOrg.id,
        userId: user.id,
        role: isFirstUser ? 'admin' : 'employee',
        createdAt: nowIso,
      });
    }

    await store.flush();

    const token = signToken(user);
    const prefs = store.getUserPreferences(user.id);
    res.status(201).json({
      token,
      user: sanitizeUser(user as unknown as Record<string, unknown>),
      preferences: prefs,
      whatsapp: whatsapp.getStatus(),
    });
  });

  app.post('/api/auth/login', (req, res) => {
    if (!checkAuthRateLimit(req, res)) return;
    const schema = z.object({
      identifier: z.string().trim().min(1).optional(),
      email: z.string().trim().min(1).optional(),
      password: z.string().min(1).optional(),
      userId: z.string().min(1).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Некорректные данные входа.' });
      return;
    }

    const rawLookup = parsed.data.identifier || parsed.data.email || '';
    let user = rawLookup
      ? rawLookup.includes('@') && !rawLookup.startsWith('@')
        ? store.getUserByEmail(rawLookup)
        : store.getUserByUsername(rawLookup) || store.getUserByEmail(rawLookup)
      : undefined;

    if (parsed.data.userId && process.env.NODE_ENV !== 'production') {
      user = store.getUserById(parsed.data.userId);
    } else if (user && parsed.data.password) {
      if (!verifyPassword(parsed.data.password, user.passwordHash)) {
        res.status(401).json({ error: 'Неверный логин или пароль.' });
        return;
      }
    } else {
      res.status(401).json({ error: 'Укажите email / @username и пароль.' });
      return;
    }

    if (!user) {
      res.status(401).json({ error: 'Пользователь не найден.' });
      return;
    }

    const token = signToken(user);
    const prefs = store.getUserPreferences(user.id);
    res.json({
      token,
      user: sanitizeUser(user as unknown as Record<string, unknown>),
      preferences: prefs,
      whatsapp: whatsapp.getStatus(),
    });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    res.json({
      user: sanitizeUser(user as unknown as Record<string, unknown>),
      preferences: store.getUserPreferences(user.id),
      emojiPreferences: store.getEmojiPrefs(user.id),
      whatsapp: whatsapp.getStatus(),
    });
  });

  app.get('/api/users/search', requireAuth, (req: AuthenticatedRequest, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const users = store.searchUsers(q, req.user!.id, 25).map((u) => ({
      id: u.id,
      name: u.name,
      username: u.username ?? null,
      avatarInitials: u.avatarInitials,
      avatarUrl: u.avatarUrl ?? null,
      bio: u.bio ?? '',
      online: hub.isUserOnline(u.id),
      lastSeenAt: u.lastSeenAt ?? null,
    }));
    res.json({ users });
  });

  app.post('/api/chats/direct', requireAuth, async (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      targetUserId: z.string().min(1),
      organizationId: z.string().min(1).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Выберите пользователя для чата.' });
      return;
    }
    const me = req.user!;
    const target = store.getUserById(parsed.data.targetUserId);
    if (!target) {
      res.status(404).json({ error: 'Пользователь не найден.' });
      return;
    }
    if (target.id === me.id) {
      res.status(400).json({ error: 'Нельзя создать личный чат с самим собой.' });
      return;
    }

    const directKey = `dm:${[me.id, target.id].sort().join(':')}`;
    const existing = store.getDirectConversationByKey(directKey);
    if (existing) {
      res.json({ conversation: serializeConversationForUser(existing, me.id), created: false });
      return;
    }

    const myOrgs = store.getOrganizationsForUser(me.id, false);
    const org =
      (parsed.data.organizationId && myOrgs.find((o) => o.id === parsed.data.organizationId)) ||
      store.getOrganizationById('org_nexus') ||
      myOrgs[0];
    if (!org) {
      res.status(400).json({ error: 'Нет доступного рабочего пространства.' });
      return;
    }

    const nowIso = new Date().toISOString();
    if (!store.getMembership(org.id, me.id)) {
      store.addMembership({ id: `mem_${crypto.randomUUID().slice(0, 10)}`, organizationId: org.id, userId: me.id, role: 'employee', createdAt: nowIso });
    }
    if (!store.getMembership(org.id, target.id)) {
      store.addMembership({ id: `mem_${crypto.randomUUID().slice(0, 10)}`, organizationId: org.id, userId: target.id, role: 'employee', createdAt: nowIso });
    }

    const contactId = `ct_${crypto.randomUUID().slice(0, 10)}`;
    const convId = `conv_${crypto.randomUUID().slice(0, 10)}`;
    const contact = {
      id: contactId,
      organizationId: org.id,
      name: target.name,
      phone: target.username ? `@${target.username}` : target.email,
      kind: target.username ? `@${target.username}` : 'Личный чат',
      notes: '',
      isGroup: false,
      memberCount: 2,
      whatsappOptIn: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const conversation: Conversation = {
      id: convId,
      organizationId: org.id,
      contactId,
      name: target.name,
      phone: target.username ? `@${target.username}` : target.email,
      kind: target.username ? `@${target.username}` : 'Личный чат',
      channelType: 'direct',
      directKey,
      participantIds: [me.id, target.id],
      unreadByUser: { [me.id]: 0, [target.id]: 0 },
      isGroup: false,
      memberCount: 2,
      status: 'open',
      ownerUserId: me.id,
      ownerName: me.name,
      unreadCount: 0,
      tags: [],
      reminderDueAt: null,
      reminderFired: false,
      pinnedMessageId: null,
      lastActivityLabel: nowTimeLabel(),
      updatedAt: nowIso,
      createdAt: nowIso,
    };

    store.createConversation(contact, conversation);
    await store.flush();

    hub.broadcastToUsers([me.id, target.id], 'conversation:updated', { conversationId: convId }, org.id);
    res.status(201).json({ conversation: serializeConversationForUser(conversation, me.id), created: true });
  });

  app.post('/api/chats/group', requireAuth, async (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      name: z.string().trim().min(2, 'Название группы минимум 2 символа.').max(80),
      description: z.string().trim().max(300).optional(),
      memberUserIds: z.array(z.string().min(1)).min(1, 'Добавьте хотя бы одного участника.').max(100),
      organizationId: z.string().min(1).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Некорректные данные группы.' });
      return;
    }

    const me = req.user!;
    const uniqueIds = new Set<string>([me.id]);
    for (const id of parsed.data.memberUserIds) {
      if (store.getUserById(id)) uniqueIds.add(id);
    }
    const participantIds = [...uniqueIds];
    if (participantIds.length < 2) {
      res.status(400).json({ error: 'Нужно выбрать хотя бы одного другого пользователя.' });
      return;
    }

    const myOrgs = store.getOrganizationsForUser(me.id, false);
    const org =
      (parsed.data.organizationId && myOrgs.find((o) => o.id === parsed.data.organizationId)) ||
      store.getOrganizationById('org_nexus') ||
      myOrgs[0];
    if (!org) {
      res.status(400).json({ error: 'Нет доступного рабочего пространства.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const timeLabel = nowTimeLabel();
    for (const pid of participantIds) {
      if (!store.getMembership(org.id, pid)) {
        store.addMembership({ id: `mem_${crypto.randomUUID().slice(0, 10)}`, organizationId: org.id, userId: pid, role: 'employee', createdAt: nowIso });
      }
    }

    const unreadByUser: Record<string, number> = {};
    for (const pid of participantIds) unreadByUser[pid] = 0;

    const contactId = `ct_${crypto.randomUUID().slice(0, 10)}`;
    const convId = `conv_${crypto.randomUUID().slice(0, 10)}`;
    const contact = {
      id: contactId,
      organizationId: org.id,
      name: parsed.data.name,
      phone: '',
      kind: 'Группа',
      notes: '',
      isGroup: true,
      memberCount: participantIds.length,
      whatsappOptIn: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const conversation: Conversation = {
      id: convId,
      organizationId: org.id,
      contactId,
      name: parsed.data.name,
      phone: '',
      kind: 'Группа',
      channelType: 'group',
      directKey: null,
      participantIds,
      adminUserIds: [me.id],
      avatarUrl: null,
      description: parsed.data.description || '',
      inviteCode: crypto.randomBytes(6).toString('hex'),
      unreadByUser,
      isGroup: true,
      memberCount: participantIds.length,
      status: 'open',
      ownerUserId: me.id,
      ownerName: me.name,
      unreadCount: 0,
      tags: [],
      reminderDueAt: null,
      reminderFired: false,
      pinnedMessageId: null,
      lastActivityLabel: timeLabel,
      updatedAt: nowIso,
      createdAt: nowIso,
    };

    store.createConversation(contact, conversation);
    store.addMessage({
      id: `msg_${crypto.randomUUID().slice(0, 12)}`,
      conversationId: convId,
      organizationId: org.id,
      direction: 'sys',
      systemType: 'info',
      text: `${me.name} создал(а) группу «${parsed.data.name}» (${participantIds.length} уч.)`,
      createdAt: nowIso,
      timeLabel,
    });
    await store.flush();

    hub.broadcastToUsers(participantIds, 'conversation:updated', { conversationId: convId }, org.id);
    res.status(201).json({ conversation: serializeConversationForUser(conversation, me.id) });
  });

  // Group Chat Participant Management
  const isGroupManager = (conv: Conversation, userId: string) =>
    conv.ownerUserId === userId || (Array.isArray(conv.adminUserIds) && conv.adminUserIds.includes(userId));

  app.get('/api/chats/:id/participants', requireAuth, (req: AuthenticatedRequest, res) => {
    const conv = store.getConversationById(req.params.id);
    if (!conv || !store.hasConversationAccess(conv, req.user!.id)) {
      res.status(404).json({ error: 'Чат не найден или нет доступа.' });
      return;
    }
    const ids = Array.isArray(conv.participantIds) ? conv.participantIds : [];
    const admins = new Set(conv.adminUserIds || []);
    const participants = ids
      .map((uid) => store.getUserById(uid))
      .filter((u): u is NonNullable<typeof u> => Boolean(u))
      .map((u) => ({
        id: u.id,
        name: u.name,
        username: u.username ?? null,
        avatarInitials: u.avatarInitials,
        avatarUrl: u.avatarUrl ?? null,
        online: hub.isUserOnline(u.id),
        isOwner: u.id === conv.ownerUserId,
        isAdmin: u.id === conv.ownerUserId || admins.has(u.id),
      }));
    res.json({
      participants,
      canManage: isGroupManager(conv, req.user!.id),
      isOwner: conv.ownerUserId === req.user!.id,
      inviteCode: conv.inviteCode ?? null,
    });
  });

  app.post('/api/chats/:id/avatar', requireAuth, upload.single('file'), async (req: AuthenticatedRequest, res) => {
    const conv = store.getConversationById(req.params.id);
    if (!conv || conv.channelType !== 'group' || !store.hasConversationAccess(conv, req.user!.id)) {
      res.status(404).json({ error: 'Групповой чат не найден или нет доступа.' });
      return;
    }
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Выберите изображение для аватара группы.' });
      return;
    }
    const baseMime = (file.mimetype || '').split(';')[0].trim().toLowerCase();
    if (!ALLOWED_IMAGE_MIME.has(baseMime) || baseMime === 'image/svg+xml') {
      res.status(400).json({ error: 'Поддерживаются только PNG, JPEG, WebP или GIF.' });
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      res.status(400).json({ error: 'Размер фото группы не должен превышать 5 МБ.' });
      return;
    }

    const ext = path.extname(file.originalname) || '.png';
    const stored = await storage.put(file.buffer, ext, baseMime);
    const mediaId = `med_${crypto.randomUUID().slice(0, 12)}`;
    const nowIso = new Date().toISOString();
    store.addMedia({
      id: mediaId,
      organizationId: conv.organizationId,
      uploadedByUserId: req.user!.id,
      kind: 'image',
      fileName: `group-avatar-${conv.id}${ext}`,
      mimeType: baseMime,
      sizeBytes: stored.sizeBytes,
      storageDriver: stored.storageDriver,
      storageKey: stored.storageKey,
      url: `/api/media/${mediaId}`,
      createdAt: nowIso,
    });

    const updated = store.updateConversation(conv.id, { avatarUrl: `/api/media/${mediaId}` });
    store.addMessage({
      id: `msg_${crypto.randomUUID().slice(0, 12)}`,
      conversationId: conv.id,
      organizationId: conv.organizationId,
      direction: 'sys',
      systemType: 'info',
      text: `${req.user!.name} обновил(а) фото группы`,
      createdAt: nowIso,
      timeLabel: nowTimeLabel(),
    });
    await store.flush();

    broadcastConversationEvent(updated || conv, 'conversation:updated', { conversationId: conv.id });
    res.status(201).json({ conversation: serializeConversationForUser(updated || conv, req.user!.id) });
  });

  app.delete('/api/chats/:id/participants/:userId', requireAuth, async (req: AuthenticatedRequest, res) => {
    const conv = store.getConversationById(req.params.id);
    if (!conv || conv.channelType !== 'group' || !store.hasConversationAccess(conv, req.user!.id)) {
      res.status(404).json({ error: 'Групповой чат не найден или нет доступа.' });
      return;
    }
    if (!isGroupManager(conv, req.user!.id)) {
      res.status(403).json({ error: 'Исключать участников могут только создатель или администраторы группы.' });
      return;
    }
    const targetId = req.params.userId;
    if (targetId === conv.ownerUserId) {
      res.status(400).json({ error: 'Нельзя исключить создателя группы.' });
      return;
    }
    const prevIds = conv.participantIds || [];
    if (!prevIds.includes(targetId)) {
      res.status(404).json({ error: 'Участник не найден в группе.' });
      return;
    }
    const targetUser = store.getUserById(targetId);
    const nextIds = prevIds.filter((uid) => uid !== targetId);
    const nextAdmins = (conv.adminUserIds || []).filter((uid) => uid !== targetId);
    const nextUnread = { ...(conv.unreadByUser || {}) };
    delete nextUnread[targetId];

    const updated = store.updateConversation(conv.id, {
      participantIds: nextIds,
      adminUserIds: nextAdmins,
      memberCount: nextIds.length,
      unreadByUser: nextUnread,
    });
    const nowIso = new Date().toISOString();
    store.addMessage({
      id: `msg_${crypto.randomUUID().slice(0, 12)}`,
      conversationId: conv.id,
      organizationId: conv.organizationId,
      direction: 'sys',
      systemType: 'info',
      text: `${req.user!.name} исключил(а) ${targetUser?.name || 'участника'} из группы`,
      createdAt: nowIso,
      timeLabel: nowTimeLabel(),
    });
    await store.flush();

    hub.broadcastToUsers(prevIds, 'conversation:updated', { conversationId: conv.id }, conv.organizationId);
    res.json({ conversation: serializeConversationForUser(updated || conv, req.user!.id), removedUserId: targetId });
  });

  app.patch('/api/chats/:id/participants/:userId/role', requireAuth, async (req: AuthenticatedRequest, res) => {
    const conv = store.getConversationById(req.params.id);
    if (!conv || conv.channelType !== 'group' || !store.hasConversationAccess(conv, req.user!.id)) {
      res.status(404).json({ error: 'Групповой чат не найден или нет доступа.' });
      return;
    }
    if (conv.ownerUserId !== req.user!.id) {
      res.status(403).json({ error: 'Назначать администраторов может только создатель группы.' });
      return;
    }
    const targetId = req.params.userId;
    if (targetId === conv.ownerUserId || !(conv.participantIds || []).includes(targetId)) {
      res.status(400).json({ error: 'Нельзя изменить роль этого участника.' });
      return;
    }
    const isAdmin = Boolean(req.body?.isAdmin);
    const admins = new Set(conv.adminUserIds || [conv.ownerUserId]);
    if (isAdmin) admins.add(targetId);
    else admins.delete(targetId);

    const updated = store.updateConversation(conv.id, { adminUserIds: [...admins] });
    const targetUser = store.getUserById(targetId);
    store.addMessage({
      id: `msg_${crypto.randomUUID().slice(0, 12)}`,
      conversationId: conv.id,
      organizationId: conv.organizationId,
      direction: 'sys',
      systemType: 'info',
      text: isAdmin
        ? `${targetUser?.name || 'Участник'} назначен(а) администратором группы`
        : `${targetUser?.name || 'Участник'} снят(а) с роли администратора`,
      createdAt: new Date().toISOString(),
      timeLabel: nowTimeLabel(),
    });
    await store.flush();

    broadcastConversationEvent(updated || conv, 'conversation:updated', { conversationId: conv.id });
    res.json({ conversation: serializeConversationForUser(updated || conv, req.user!.id), isAdmin });
  });

  app.post('/api/chats/:id/invite-link', requireAuth, async (req: AuthenticatedRequest, res) => {
    const conv = store.getConversationById(req.params.id);
    if (!conv || conv.channelType !== 'group' || !store.hasConversationAccess(conv, req.user!.id)) {
      res.status(404).json({ error: 'Групповой чат не найден или нет доступа.' });
      return;
    }
    const forceRotate = Boolean(req.body?.rotate);
    if (forceRotate && !isGroupManager(conv, req.user!.id)) {
      res.status(403).json({ error: 'Обновлять ссылку-приглашение могут только админы группы.' });
      return;
    }
    const inviteCode = forceRotate || !conv.inviteCode ? crypto.randomBytes(6).toString('hex') : conv.inviteCode;
    if (inviteCode !== conv.inviteCode) {
      store.updateConversation(conv.id, { inviteCode });
      await store.flush();
    }
    res.json({ inviteCode });
  });

  app.post('/api/chats/join/:inviteCode', requireAuth, async (req: AuthenticatedRequest, res) => {
    const conv = store.getGroupByInviteCode(req.params.inviteCode);
    if (!conv) {
      res.status(404).json({ error: 'Ссылка-приглашение недействительна или устарела.' });
      return;
    }
    const me = req.user!;
    const nowIso = new Date().toISOString();
    if (!store.getMembership(conv.organizationId, me.id)) {
      store.addMembership({
        id: `mem_${crypto.randomUUID().slice(0, 10)}`,
        organizationId: conv.organizationId,
        userId: me.id,
        role: 'employee',
        createdAt: nowIso,
      });
    }
    const prevIds = conv.participantIds || [];
    if (prevIds.includes(me.id)) {
      res.json({ conversation: serializeConversationForUser(conv, me.id), joined: false });
      return;
    }
    const nextIds = [...prevIds, me.id];
    const nextUnread = { ...(conv.unreadByUser || {}), [me.id]: 0 };
    const updated = store.updateConversation(conv.id, {
      participantIds: nextIds,
      memberCount: nextIds.length,
      unreadByUser: nextUnread,
    });
    store.addMessage({
      id: `msg_${crypto.randomUUID().slice(0, 12)}`,
      conversationId: conv.id,
      organizationId: conv.organizationId,
      direction: 'sys',
      systemType: 'info',
      text: `${me.name} присоединился(лась) к группе по ссылке`,
      createdAt: nowIso,
      timeLabel: nowTimeLabel(),
    });
    await store.flush();

    hub.broadcastToUsers(nextIds, 'conversation:updated', { conversationId: conv.id }, conv.organizationId);
    res.status(201).json({ conversation: serializeConversationForUser(updated || conv, me.id), joined: true });
  });

  app.post('/api/chats/:id/participants', requireAuth, async (req: AuthenticatedRequest, res) => {
    const conv = store.getConversationById(req.params.id);
    if (!conv || conv.channelType !== 'group' || !store.hasConversationAccess(conv, req.user!.id)) {
      res.status(404).json({ error: 'Групповой чат не найден или нет доступа.' });
      return;
    }
    const schema = z.object({ userIds: z.array(z.string().min(1)).min(1).max(50) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Выберите пользователей для добавления.' });
      return;
    }

    const currentIds = new Set(conv.participantIds || []);
    const addedNames: string[] = [];
    const nowIso = new Date().toISOString();
    for (const uid of parsed.data.userIds) {
      if (currentIds.has(uid)) continue;
      const u = store.getUserById(uid);
      if (!u) continue;
      currentIds.add(uid);
      addedNames.push(u.name);
      if (!store.getMembership(conv.organizationId, uid)) {
        store.addMembership({
          id: `mem_${crypto.randomUUID().slice(0, 10)}`,
          organizationId: conv.organizationId,
          userId: uid,
          role: 'employee',
          createdAt: nowIso,
        });
      }
    }

    if (addedNames.length === 0) {
      res.json({ conversation: serializeConversationForUser(conv, req.user!.id), addedCount: 0 });
      return;
    }

    const nextIds = [...currentIds];
    const nextUnread = { ...(conv.unreadByUser || {}) };
    for (const uid of nextIds) {
      if (nextUnread[uid] === undefined) nextUnread[uid] = 0;
    }
    const updated = store.updateConversation(conv.id, {
      participantIds: nextIds,
      memberCount: nextIds.length,
      unreadByUser: nextUnread,
    });
    const timeLabel = nowTimeLabel();
    store.addMessage({
      id: `msg_${crypto.randomUUID().slice(0, 12)}`,
      conversationId: conv.id,
      organizationId: conv.organizationId,
      direction: 'sys',
      systemType: 'info',
      text: `${req.user!.name} добавил(а): ${addedNames.join(', ')}`,
      createdAt: nowIso,
      timeLabel,
    });
    await store.flush();

    hub.broadcastToUsers(nextIds, 'conversation:updated', { conversationId: conv.id }, conv.organizationId);
    res.json({ conversation: serializeConversationForUser(updated || conv, req.user!.id), addedCount: addedNames.length });
  });

  app.post('/api/chats/:id/leave', requireAuth, async (req: AuthenticatedRequest, res) => {
    const conv = store.getConversationById(req.params.id);
    if (!conv || conv.channelType !== 'group' || !store.hasConversationAccess(conv, req.user!.id)) {
      res.status(404).json({ error: 'Групповой чат не найден или нет доступа.' });
      return;
    }
    const prevIds = conv.participantIds || [];
    const nextIds = prevIds.filter((uid) => uid !== req.user!.id);
    const nextUnread = { ...(conv.unreadByUser || {}) };
    delete nextUnread[req.user!.id];
    const nextOwnerId = conv.ownerUserId === req.user!.id && nextIds[0] ? nextIds[0] : conv.ownerUserId;
    const nextOwnerName = store.getUserById(nextOwnerId)?.name || conv.ownerName;

    store.updateConversation(conv.id, {
      participantIds: nextIds,
      memberCount: nextIds.length,
      unreadByUser: nextUnread,
      ownerUserId: nextOwnerId,
      ownerName: nextOwnerName,
    });

    const nowIso = new Date().toISOString();
    store.addMessage({
      id: `msg_${crypto.randomUUID().slice(0, 12)}`,
      conversationId: conv.id,
      organizationId: conv.organizationId,
      direction: 'sys',
      systemType: 'info',
      text: `${req.user!.name} покинул(а) группу`,
      createdAt: nowIso,
      timeLabel: nowTimeLabel(),
    });
    await store.flush();

    hub.broadcastToUsers(prevIds, 'conversation:updated', { conversationId: conv.id }, conv.organizationId);
    res.json({ left: true });
  });

  // ===========================================================================
  // 3. User Preferences & Web Push Subscriptions
  // ===========================================================================
  app.get('/api/push/public-key', requireAuth, async (_req: AuthenticatedRequest, res) => {
    const publicKey = webPush.getPublicKey();
    await store.flush();
    res.json({ publicKey, enabled: true });
  });

  app.post('/api/push/subscribe', requireAuth, async (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      endpoint: z.string().url().refine((u) => u.startsWith('https://'), 'Push endpoint must use HTTPS.'),
      keys: z.object({
        p256dh: z.string().min(20).max(200),
        auth: z.string().min(10).max(100),
      }),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Некорректные данные Web Push подписки.' });
      return;
    }
    const nowIso = new Date().toISOString();
    store.upsertPushSubscription({
      id: `push_${crypto.randomUUID().slice(0, 10)}`,
      userId: req.user!.id,
      endpoint: parsed.data.endpoint,
      keys: parsed.data.keys,
      userAgent: String(req.headers['user-agent'] || '').slice(0, 180),
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    await store.flush();
    res.status(201).json({
      subscribed: true,
      count: store.getPushSubscriptionsForUser(req.user!.id).length,
    });
  });

  app.delete('/api/push/subscribe', requireAuth, async (req: AuthenticatedRequest, res) => {
    const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint : '';
    if (endpoint) {
      store.removePushSubscription(endpoint, req.user!.id);
      await store.flush();
    }
    res.json({ subscribed: false });
  });

  app.post('/api/push/test', requireAuth, async (req: AuthenticatedRequest, res) => {
    const result = await webPush.sendToUsers([req.user!.id], {
      title: 'NEXUS 2.0',
      body: 'Уведомления работают! Новые сообщения будут приходить прямо сюда.',
      tag: 'nexus-test',
      timestamp: Date.now(),
    });
    res.json(result);
  });

  app.patch('/api/preferences', requireAuth, (req: AuthenticatedRequest, res) => {
    const patch = parsePreferencesPatch(req.body);
    if (!patch) {
      res.status(400).json({ error: 'Недопустимые настройки пользователя.' });
      return;
    }
    const updated = store.updateUserPreferences(req.user!.id, patch);
    res.json({ preferences: updated });
  });

  // ===========================================================================
  // 4. Organizations (RBAC Enforced)
  // ===========================================================================
  app.get('/api/organizations', requireAuth, (req: AuthenticatedRequest, res) => {
    const includeArchived = req.query.includeArchived === '1';
    const user = req.user!;
    const orgs = store.getOrganizationsForUser(user.id, includeArchived).map((org) => {
      const role = getOrgRole(store, user.id, org.id);
      const convs = store.getConversationsVisibleToUser(org.id, user.id);
      const unreadOf = (c: Conversation) =>
        c.channelType === 'direct' || c.channelType === 'group' ? (c.unreadByUser?.[user.id] ?? 0) : c.unreadCount;
      const unreadCount = convs.reduce((sum, c) => sum + unreadOf(c), 0);
      const needReplyCount = convs.filter(
        (c) => c.status === 'open' && (c.tags.includes('Ответить') || Boolean(c.reminderDueAt) || (unreadOf(c) > 0 && !c.isGroup))
      ).length;
      const members = store.getMembersForOrg(org.id).map((m) => ({
        userId: m.user.id,
        name: m.user.name,
        email: m.user.email,
        avatarInitials: m.user.avatarInitials,
        role: m.role,
      }));
      return {
        ...org,
        myRole: role,
        unreadCount,
        needReplyCount,
        conversationCount: convs.length,
        members,
      };
    });
    res.json({ organizations: orgs });
  });

  app.post('/api/organizations', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    if (!hasRoleAtLeast(user.globalRole, ['admin', 'manager'])) {
      res.status(403).json({ error: 'Создавать организации могут только администраторы и менеджеры.' });
      return;
    }
    const schema = z.object({
      name: z.string().trim().min(2, 'Название должно содержать минимум 2 символа').max(80),
      category: z.enum(['edu', 'sales', 'support', 'other']).default('edu'),
      description: z.string().trim().max(240).default(''),
      phone: z.string().trim().max(40).default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Некорректные данные организации.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const id = `org_${crypto.randomUUID().slice(0, 10)}`;
    const slug = `${parsed.data.name
      .toLowerCase()
      .replace(/[^a-z0-9а-яё]+/gi, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 24) || 'org'}-${id.slice(-4)}`;

    const org = {
      id,
      slug,
      name: parsed.data.name,
      category: parsed.data.category,
      description: parsed.data.description,
      phone: parsed.data.phone,
      archived: false,
      archivedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const memberships = [
      { id: `mem_${crypto.randomUUID().slice(0, 8)}`, organizationId: id, userId: user.id, role: 'admin' as const, createdAt: nowIso },
    ];
    // Add admin user if a manager created it, so admin retains oversight
    if (user.id !== 'u_admin' && store.getUserById('u_admin')) {
      memberships.push({
        id: `mem_${crypto.randomUUID().slice(0, 8)}`,
        organizationId: id,
        userId: 'u_admin',
        role: 'admin' as const,
        createdAt: nowIso,
      });
    }

    const defaultLabels =
      parsed.data.category === 'sales'
        ? [
            { id: `lbl_${crypto.randomUUID().slice(0, 8)}`, organizationId: id, name: 'Ответить', color: 'amber' as const, createdAt: nowIso },
            { id: `lbl_${crypto.randomUUID().slice(0, 8)}`, organizationId: id, name: 'Новый лид', color: 'emerald' as const, createdAt: nowIso },
            { id: `lbl_${crypto.randomUUID().slice(0, 8)}`, organizationId: id, name: 'Счёт', color: 'neutral' as const, createdAt: nowIso },
            { id: `lbl_${crypto.randomUUID().slice(0, 8)}`, organizationId: id, name: 'Перезвонить', color: 'amber' as const, createdAt: nowIso },
          ]
        : [
            { id: `lbl_${crypto.randomUUID().slice(0, 8)}`, organizationId: id, name: 'Ответить', color: 'amber' as const, createdAt: nowIso },
            { id: `lbl_${crypto.randomUUID().slice(0, 8)}`, organizationId: id, name: 'Жалоба', color: 'red' as const, createdAt: nowIso },
            { id: `lbl_${crypto.randomUUID().slice(0, 8)}`, organizationId: id, name: 'Счёт', color: 'neutral' as const, createdAt: nowIso },
            { id: `lbl_${crypto.randomUUID().slice(0, 8)}`, organizationId: id, name: 'Возврат', color: 'red' as const, createdAt: nowIso },
          ];

    store.createOrganization(org, memberships, defaultLabels);
    hub.broadcastToAllAuthorized('organization:updated', { action: 'created', organization: org });
    res.status(201).json({ organization: { ...org, myRole: 'admin' } });
  });

  app.patch('/api/organizations/:orgId', requireAuth, (req: AuthenticatedRequest, res) => {
    const { orgId } = req.params;
    const role = getOrgRole(store, req.user!.id, orgId);
    if (!hasRoleAtLeast(role, ['admin', 'manager'])) {
      res.status(403).json({ error: 'Недостаточно прав для редактирования организации.' });
      return;
    }
    const schema = z.object({
      name: z.string().trim().min(2).max(80).optional(),
      category: z.enum(['edu', 'sales', 'support', 'other']).optional(),
      description: z.string().trim().max(240).optional(),
      phone: z.string().trim().max(40).optional(),
      archived: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Некорректные данные организации.' });
      return;
    }
    const patch = {
      ...parsed.data,
      ...(parsed.data.archived !== undefined ? { archivedAt: parsed.data.archived ? new Date().toISOString() : null } : {}),
    };
    const updated = store.updateOrganization(orgId, patch);
    if (!updated) {
      res.status(404).json({ error: 'Организация не найдена.' });
      return;
    }
    hub.broadcastToOrg(orgId, 'organization:updated', { action: 'updated', organization: updated });
    res.json({ organization: updated });
  });

  app.delete('/api/organizations/:orgId', requireAuth, (req: AuthenticatedRequest, res) => {
    const { orgId } = req.params;
    const role = getOrgRole(store, req.user!.id, orgId);
    if (role !== 'admin') {
      res.status(403).json({ error: 'Архивировать или удалять организацию может только администратор.' });
      return;
    }
    const activeOrgs = store.getOrganizationsForUser(req.user!.id, false);
    if (activeOrgs.length <= 1) {
      res.status(400).json({ error: 'Нельзя архивировать единственную активную организацию.' });
      return;
    }
    // Archive by default — never permanently destroy conversation history!
    const archived = store.updateOrganization(orgId, {
      archived: true,
      archivedAt: new Date().toISOString(),
    });
    if (!archived) {
      res.status(404).json({ error: 'Организация не найдена.' });
      return;
    }
    hub.broadcastToOrg(orgId, 'organization:updated', { action: 'archived', organization: archived });
    res.json({
      organization: archived,
      message: 'Организация перенесена в архив. История диалогов сохранена.',
    });
  });

  // ===========================================================================
  // 5. Conversations & Messages
  // ===========================================================================
  app.get('/api/organizations/:orgId/conversations', requireAuth, (req: AuthenticatedRequest, res) => {
    const { orgId } = req.params;
    if (!getOrgRole(store, req.user!.id, orgId)) {
      res.status(403).json({ error: 'Нет доступа к этой организации.' });
      return;
    }
    transfers.sweepExpired();

    const conversations = store.getConversationsVisibleToUser(orgId, req.user!.id).map((c) => {
      const pinned = c.pinnedMessageId ? store.getMessageById(c.pinnedMessageId) ?? null : null;
      const pendingTransfer = store.getPendingTransferForConversation(c.id) ?? null;

      return {
        ...serializeConversationForUser(c, req.user!.id),
        pinnedMessage: pinned ? serializeMessageForUser(pinned, c, req.user!.id) : null,
        pendingTransfer,
      };
    });

    res.json({
      conversations,
      labels: store.getLabelsForOrg(orgId),
      quickReplies: store.getQuickRepliesForOrg(orgId),
      members: store.getMembersForOrg(orgId).map((m) => ({
        userId: m.user.id,
        name: m.user.name,
        email: m.user.email,
        avatarInitials: m.user.avatarInitials,
        role: m.role,
      })),
    });
  });

  app.post('/api/organizations/:orgId/conversations', requireAuth, (req: AuthenticatedRequest, res) => {
    const { orgId } = req.params;
    if (!getOrgRole(store, req.user!.id, orgId)) {
      res.status(403).json({ error: 'Нет доступа к этой организации.' });
      return;
    }
    const schema = z.object({
      name: z.string().trim().min(1).max(100),
      phone: z.string().trim().max(40).default(''),
      kind: z.string().trim().max(40).default(''),
      isGroup: z.boolean().default(false),
      memberCount: z.number().int().min(0).max(5000).default(0),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Некорректные данные контакта или группы.' });
      return;
    }
    const nowIso = new Date().toISOString();
    const displayName =
      parsed.data.isGroup && !parsed.data.name.startsWith('Группа:')
        ? `Группа: ${parsed.data.name}`
        : parsed.data.name;

    const contactId = `ct_${crypto.randomUUID().slice(0, 10)}`;
    const convId = `conv_${crypto.randomUUID().slice(0, 10)}`;
    const contact = {
      id: contactId,
      organizationId: orgId,
      name: displayName,
      phone: parsed.data.phone,
      kind: parsed.data.kind,
      notes: '',
      isGroup: parsed.data.isGroup,
      memberCount: parsed.data.memberCount,
      whatsappOptIn: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const conversation = {
      id: convId,
      organizationId: orgId,
      contactId,
      name: displayName,
      phone: parsed.data.phone,
      kind: parsed.data.kind,
      isGroup: parsed.data.isGroup,
      memberCount: parsed.data.memberCount,
      status: 'open' as const,
      ownerUserId: req.user!.id,
      ownerName: req.user!.name,
      unreadCount: 0,
      tags: [],
      reminderDueAt: null,
      reminderFired: false,
      pinnedMessageId: null,
      lastActivityLabel: nowTimeLabel(),
      updatedAt: nowIso,
      createdAt: nowIso,
    };

    store.createConversation(contact, conversation);
    hub.broadcastToOrg(orgId, 'conversation:updated', { conversation });
    res.status(201).json({ conversation });
  });

  app.get('/api/conversations/:id/messages', requireAuth, (req: AuthenticatedRequest, res) => {
    const conv = store.getConversationById(req.params.id);
    if (!conv) {
      res.status(404).json({ error: 'Диалог не найден.' });
      return;
    }
    if (!store.hasConversationAccess(conv, req.user!.id)) {
      res.status(403).json({ error: 'Нет доступа к этому диалогу.' });
      return;
    }
    transfers.sweepExpired();

    if (req.query.markRead === '1') {
      const readChanged = store.markConversationReadForUser(conv.id, req.user!.id);
      if (readChanged) {
        broadcastConversationEvent(conv, 'conversation:updated', {
          conversationId: conv.id,
          reason: 'read',
          readByUserId: req.user!.id,
          conversation: store.getConversationById(conv.id),
        });
      }
    }

    const latestConv = store.getConversationById(conv.id) || conv;
    const messages = store.getMessagesWithReactions(conv.id).map((m) => serializeMessageForUser(m, latestConv, req.user!.id));
    const pendingTransfer = store.getPendingTransferForConversation(conv.id) ?? null;
    const transferAudit = store.getTransferAuditForConversation(conv.id);
    res.json({
      conversation: serializeConversationForUser(latestConv, req.user!.id),
      messages,
      pendingTransfer,
      transferAudit,
    });
  });

  // Lightweight read acknowledgement (avoids fetching full message history on every incoming WS message)
  app.post('/api/conversations/:id/read', requireAuth, (req: AuthenticatedRequest, res) => {
    const conv = store.getConversationById(req.params.id);
    if (!conv) {
      res.status(404).json({ error: 'Диалог не найден.' });
      return;
    }
    if (!store.hasConversationAccess(conv, req.user!.id)) {
      res.status(403).json({ error: 'Нет доступа к этому диалогу.' });
      return;
    }
    const readChanged = store.markConversationReadForUser(conv.id, req.user!.id);
    const latestConv = store.getConversationById(conv.id) || conv;
    if (readChanged) {
      broadcastConversationEvent(latestConv, 'conversation:updated', {
        conversationId: conv.id,
        reason: 'read',
        readByUserId: req.user!.id,
        conversation: latestConv,
      });
    }
    res.json({
      readChanged,
      conversation: serializeConversationForUser(latestConv, req.user!.id),
    });
  });

  app.put('/api/conversations/:id/messages/:messageId/reaction', requireAuth, (req: AuthenticatedRequest, res) => {
    const conv = store.getConversationById(req.params.id);
    if (!conv) { res.status(404).json({ error: 'Диалог не найден.' }); return; }
    const userId = req.user!.id;
    if (!store.hasConversationAccess(conv, userId)) {
      res.status(403).json({ error: 'Нет доступа к этому диалогу.' });
      return;
    }
    const message = store.getMessageById(req.params.messageId);
    if (!message || message.conversationId !== conv.id || message.organizationId !== conv.organizationId || message.direction === 'sys') {
      res.status(404).json({ error: 'Сообщение недоступно для реакций.' });
      return;
    }
    const emoji: unknown = req.body?.emoji;
    if (emoji !== null && !isReactionEmoji(emoji)) {
      res.status(400).json({ error: 'Выберите один эмодзи.' });
      return;
    }
    store.setMessageReaction(message.id, userId, emoji);
    const change = { conversationId: conv.id, messageId: message.id, userId, emoji };
    broadcastConversationEvent(conv, 'message:reaction', change);
    res.json(change);
  });

  // CRITICAL FIX: Block sending messages when conversation is completed!
  app.post('/api/conversations/:id/messages', requireAuth, async (req: AuthenticatedRequest, res) => {
    const conv = store.getConversationById(req.params.id);
    if (!conv) {
      res.status(404).json({ error: 'Диалог не найден.' });
      return;
    }
    if (!store.hasConversationAccess(conv, req.user!.id)) {
      res.status(403).json({ error: 'Нет доступа к этому диалогу.' });
      return;
    }
    if (conv.status === 'done') {
      res.status(409).json({
        error: 'Диалог завершён. Нажмите «Открыть снова», чтобы отправить сообщение.',
        code: 'CONVERSATION_COMPLETED',
      });
      return;
    }

    const schema = z.object({
      text: z.string().max(4000).default(''),
      attachmentId: z.string().optional().nullable(),
      stickerId: z.string().optional().nullable(),
      replyToMessageId: z.string().optional().nullable(),
      isVideoNote: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Некорректный формат сообщения.' });
      return;
    }

    const text = parsed.data.text.trim();
    let attachment: MediaAttachment | null = null;
    let sticker: Sticker | null = null;
    let replyTo: { id: string; senderName: string; text: string } | null = null;

    if (parsed.data.replyToMessageId) {
      const targetMsg = store.getMessageById(parsed.data.replyToMessageId);
      if (targetMsg && targetMsg.conversationId === conv.id && targetMsg.direction !== 'sys' && !targetMsg.deletedAt) {
        const preview = targetMsg.text
          ? targetMsg.text.slice(0, 120)
          : targetMsg.videoNote
            ? 'Видеокружок'
            : targetMsg.voice
              ? 'Голосовое сообщение'
              : targetMsg.stickerUrl
                ? 'Стикер'
                : targetMsg.attachment?.kind === 'image'
                  ? 'Фото'
                  : targetMsg.attachment?.kind === 'video'
                    ? 'Видео'
                    : targetMsg.attachment?.fileName || 'Вложение';
        replyTo = {
          id: targetMsg.id,
          senderName: targetMsg.senderName || (targetMsg.direction === 'in' ? conv.name : 'Собеседник'),
          text: preview,
        };
      }
    }

    if (parsed.data.attachmentId) {
      const found = store.getMediaById(parsed.data.attachmentId);
      if (!found || found.organizationId !== conv.organizationId) {
        res.status(403).json({ error: 'Вложение не найдено или недоступно в этой организации.' });
        return;
      }
      attachment = found;
    }

    if (parsed.data.stickerId) {
      const foundSticker = store.getStickerById(parsed.data.stickerId);
      if (!foundSticker) {
        res.status(404).json({ error: 'Стикер не найден.' });
        return;
      }
      if (!store.getStickersForUser(req.user!.id).some((s) => s.id === foundSticker.id)) {
        res.status(403).json({ error: 'Нет доступа к личному стикеру другого пользователя.' });
        return;
      }
      sticker = foundSticker;
      // Track recent sticker usage
      const stState = store.getUserStickerState(req.user!.id);
      const nextRecent = [sticker.id, ...stState.recentIds.filter((id) => id !== sticker!.id)].slice(0, 24);
      store.updateUserStickerState(req.user!.id, { recentIds: nextRecent });
    }

    if (!text && !attachment && !sticker) {
      res.status(400).json({ error: 'Сообщение не может быть пустым.' });
      return;
    }

    const isPeerChat = conv.channelType === 'direct' || conv.channelType === 'group';
    const isInternalGroup = conv.isGroup && !whatsapp.getStatus().configured;
    let hasOnlineRecipient = false;
    if (isPeerChat && Array.isArray(conv.participantIds)) {
      hasOnlineRecipient = conv.participantIds.some((pid) => pid !== req.user!.id && hub.isUserOnline(pid));
    } else if (isInternalGroup) {
      const orgMemberIds = store.getMembersForOrg(conv.organizationId).map((m) => m.user.id);
      hasOnlineRecipient = orgMemberIds.some((uid) => uid !== req.user!.id && hub.isUserOnline(uid));
    }
    const waResult =
      isPeerChat || isInternalGroup
        ? { mode: 'live' as const, deliveryStatus: (hasOnlineRecipient ? 'delivered' : 'sent') as 'sent' | 'delivered' }
        : await whatsapp.sendText(conv.phone || '', text || (sticker ? `[Стикер: ${sticker.name}]` : '[Вложение]'));
    const nowIso = new Date().toISOString();
    const timeLabel = nowTimeLabel();
    const isVoiceAttachment = attachment?.kind === 'voice';
    const isVideoNoteAttachment = Boolean(
      parsed.data.isVideoNote ||
        attachment?.isVideoNote ||
        (attachment && /^circle-\d+\.(webm|mp4|mov|mkv)$/i.test(attachment.fileName))
    );
    const voicePayload = isVoiceAttachment && attachment
      ? {
          durationSeconds: Math.max(1, Math.round(attachment.durationSeconds || 1)),
          url: attachment.url,
        }
      : null;
    const videoNotePayload = isVideoNoteAttachment && attachment
      ? {
          durationSeconds: Math.max(1, Math.round(attachment.durationSeconds || 1)),
          url: attachment.url,
          mimeType: attachment.mimeType,
        }
      : null;

    const message: Message = {
      id: `msg_${crypto.randomUUID().slice(0, 12)}`,
      conversationId: conv.id,
      organizationId: conv.organizationId,
      direction: 'out',
      senderUserId: req.user!.id,
      senderName: req.user!.name,
      senderAvatarUrl: req.user!.avatarUrl ?? null,
      senderInitials: req.user!.avatarInitials,
      text,
      replyTo,
      attachment: isVoiceAttachment || isVideoNoteAttachment ? null : attachment,
      voice: voicePayload,
      videoNote: videoNotePayload,
      stickerId: sticker?.id ?? null,
      stickerUrl: sticker?.url ?? null,
      stickerAnimated: sticker?.isAnimated ?? false,
      stickerMimeType: sticker?.mimeType ?? null,
      deliveryStatus: waResult.deliveryStatus,
      createdAt: nowIso,
      timeLabel,
    };

    store.addMessage(message);

    let nextUnreadByUser = conv.unreadByUser ? { ...conv.unreadByUser } : undefined;
    if (isPeerChat && Array.isArray(conv.participantIds)) {
      nextUnreadByUser = { ...(conv.unreadByUser || {}) };
      for (const pid of conv.participantIds) {
        if (pid === req.user!.id) nextUnreadByUser[pid] = 0;
        else nextUnreadByUser[pid] = (nextUnreadByUser[pid] || 0) + 1;
      }
    }

    const updatedConv = store.updateConversation(conv.id, {
      unreadCount: 0,
      ...(nextUnreadByUser ? { unreadByUser: nextUnreadByUser } : {}),
      reminderDueAt: null,
      reminderFired: false,
      tags: conv.tags.filter((t) => t !== 'Ответить'),
      lastActivityLabel: timeLabel,
    });

    // Broadcast immediately over WebSocket & return HTTP 201 without blocking on Neon RTT.
    // PostgresPersistence coalesces addMessage + updateConversation into a single async transaction and logs errors.
    const targetConv = updatedConv || conv;
    broadcastConversationEvent(targetConv, 'message:new', {
      conversationId: conv.id,
      messageId: message.id,
      senderUserId: req.user!.id,
      message,
      conversation: targetConv,
    });

    // Deliver real-time Web Push notification to offline/background recipients (lock screen & notification shade)
    if (isPeerChat && Array.isArray(conv.participantIds)) {
      const recipientIds = conv.participantIds.filter((pid) => pid !== req.user!.id);
      if (recipientIds.length > 0) {
        const pushTitle =
          conv.channelType === 'group' ? `${conv.name} · ${req.user!.name}` : req.user!.name;
        const pushBody = text
          ? text.slice(0, 180)
          : videoNotePayload
            ? `Видеокружок (${videoNotePayload.durationSeconds}с)`
            : voicePayload
              ? `Голосовое сообщение (${voicePayload.durationSeconds}с)`
              : sticker
                ? `Стикер: ${sticker.name}`
                : attachment?.kind === 'image'
                  ? 'Фото'
                  : attachment?.kind === 'video'
                    ? 'Видео'
                    : attachment?.kind === 'document'
                      ? `Файл: ${attachment.fileName}`
                      : 'Новое сообщение';
        void webPush.sendToUsers(recipientIds, {
          title: pushTitle,
          body: pushBody,
          conversationId: conv.id,
          tag: `nexus-conv-${conv.id}`,
          timestamp: Date.now(),
        });
      }
    }

    res.status(201).json({
      message: serializeMessageForUser(message, targetConv, req.user!.id),
      conversation: serializeConversationForUser(targetConv, req.user!.id),
      whatsappMode: waResult.mode,
    });
  });

  // Edit own message
  app.patch('/api/conversations/:id/messages/:messageId', requireAuth, async (req: AuthenticatedRequest, res) => {
    const conv = store.getConversationById(req.params.id);
    if (!conv || !store.hasConversationAccess(conv, req.user!.id)) {
      res.status(404).json({ error: 'Диалог не найден или нет доступа.' });
      return;
    }
    const msg = store.getMessageById(req.params.messageId);
    if (!msg || msg.conversationId !== conv.id || msg.direction === 'sys' || msg.deletedAt) {
      res.status(404).json({ error: 'Сообщение не найдено.' });
      return;
    }
    if (msg.senderUserId !== req.user!.id) {
      res.status(403).json({ error: 'Можно редактировать только свои сообщения.' });
      return;
    }
    const schema = z.object({ text: z.string().trim().min(1, 'Текст не может быть пустым.').max(4000) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Некорректный текст.' });
      return;
    }

    const updated = store.updateMessage(msg.id, {
      text: parsed.data.text,
      editedAt: new Date().toISOString(),
    });

    const finalMsg = updated || msg;
    broadcastConversationEvent(conv, 'message:updated', {
      conversationId: conv.id,
      messageId: msg.id,
      senderUserId: req.user!.id,
      message: finalMsg,
    });
    res.json({ message: serializeMessageForUser(finalMsg, conv, req.user!.id) });
  });

  // Soft-delete own message (or admin)
  app.delete('/api/conversations/:id/messages/:messageId', requireAuth, async (req: AuthenticatedRequest, res) => {
    const conv = store.getConversationById(req.params.id);
    if (!conv || !store.hasConversationAccess(conv, req.user!.id)) {
      res.status(404).json({ error: 'Диалог не найден или нет доступа.' });
      return;
    }
    const msg = store.getMessageById(req.params.messageId);
    if (!msg || msg.conversationId !== conv.id || msg.direction === 'sys') {
      res.status(404).json({ error: 'Сообщение не найдено.' });
      return;
    }
    if (msg.senderUserId !== req.user!.id && req.user!.globalRole !== 'admin') {
      res.status(403).json({ error: 'Можно удалять только свои сообщения.' });
      return;
    }

    const updated = store.updateMessage(msg.id, {
      text: '',
      attachment: null,
      voice: null,
      videoNote: null,
      stickerId: null,
      stickerUrl: null,
      deletedAt: new Date().toISOString(),
    });

    const finalMsg = updated || msg;
    broadcastConversationEvent(conv, 'message:updated', {
      conversationId: conv.id,
      messageId: msg.id,
      senderUserId: req.user!.id,
      message: finalMsg,
    });
    res.json({ message: serializeMessageForUser(finalMsg, conv, req.user!.id) });
  });

  // Incoming message (auto-reopens completed conversation per MVP policy)
  app.post('/api/conversations/:id/incoming', requireAuth, (req: AuthenticatedRequest, res) => {
    const conv = store.getConversationById(req.params.id);
    if (!conv) {
      res.status(404).json({ error: 'Диалог не найден.' });
      return;
    }
    if (!getOrgRole(store, req.user!.id, conv.organizationId)) {
      res.status(403).json({ error: 'Нет доступа к диалогу другой организации.' });
      return;
    }
    const schema = z.object({
      text: z.string().trim().min(1).max(4000),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Введите текст входящего сообщения.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const timeLabel = nowTimeLabel();
    const msg: Message = {
      id: `msg_${crypto.randomUUID().slice(0, 12)}`,
      conversationId: conv.id,
      organizationId: conv.organizationId,
      direction: 'in',
      text: parsed.data.text,
      createdAt: nowIso,
      timeLabel,
    };
    store.addMessage(msg);

    const nextTags = conv.tags.includes('Ответить') ? conv.tags : [...conv.tags, 'Ответить'];
    const reopened = conv.status === 'done';
    const updatedConv = store.updateConversation(conv.id, {
      status: 'open',
      unreadCount: conv.unreadCount + 1,
      tags: nextTags,
      reminderDueAt: Date.now() + 20 * 60_000,
      reminderFired: false,
      lastActivityLabel: timeLabel,
    });

    hub.broadcastToOrg(conv.organizationId, 'message:new', { message: msg, conversation: updatedConv, reopened });
    res.status(201).json({ message: msg, conversation: updatedConv, reopened });
  });

  app.post('/api/conversations/:id/complete', requireAuth, (req: AuthenticatedRequest, res) => {
    const conv = store.getConversationById(req.params.id);
    if (!conv) {
      res.status(404).json({ error: 'Диалог не найден.' });
      return;
    }
    if (!store.hasConversationAccess(conv, req.user!.id)) {
      res.status(403).json({ error: 'Нет доступа к этому диалогу.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const timeLabel = nowTimeLabel();
    const sysMsg: Message = {
      id: `msg_${crypto.randomUUID().slice(0, 12)}`,
      conversationId: conv.id,
      organizationId: conv.organizationId,
      direction: 'sys',
      systemType: 'status',
      text: 'Диалог завершён',
      createdAt: nowIso,
      timeLabel,
    };
    if (conv.status !== 'done') {
      store.addMessage(sysMsg);
    }

    const updatedConv = store.updateConversation(conv.id, {
      status: 'done',
      reminderDueAt: null,
      reminderFired: false,
      unreadCount: 0,
      tags: conv.tags.filter((t) => t !== 'Ответить'),
      lastActivityLabel: timeLabel,
    });

    broadcastConversationEvent(updatedConv || conv, 'conversation:updated', { conversation: updatedConv, message: sysMsg });
    res.json({ conversation: serializeConversationForUser(updatedConv || conv, req.user!.id), message: sysMsg });
  });

  app.post('/api/conversations/:id/reopen', requireAuth, (req: AuthenticatedRequest, res) => {
    const conv = store.getConversationById(req.params.id);
    if (!conv) {
      res.status(404).json({ error: 'Диалог не найден.' });
      return;
    }
    if (!store.hasConversationAccess(conv, req.user!.id)) {
      res.status(403).json({ error: 'Нет доступа к этому диалогу.' });
      return;
    }

    const updatedConv = store.updateConversation(conv.id, {
      status: 'open',
    });
    broadcastConversationEvent(updatedConv || conv, 'conversation:updated', { conversation: updatedConv });
    res.json({ conversation: serializeConversationForUser(updatedConv || conv, req.user!.id) });
  });

  app.patch('/api/conversations/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const conv = store.getConversationById(req.params.id);
    if (!conv) {
      res.status(404).json({ error: 'Диалог не найден.' });
      return;
    }
    if (!store.hasConversationAccess(conv, req.user!.id)) {
      res.status(403).json({ error: 'Нет доступа к этому диалогу.' });
      return;
    }
    const schema = z.object({
      name: z.string().trim().min(1).max(100).optional(),
      description: z.string().trim().max(300).optional(),
      phone: z.string().trim().max(40).optional(),
      kind: z.string().trim().max(40).optional(),
      tags: z.array(z.string().trim().min(1).max(32)).max(12).optional(),
      reminderDueAt: z.number().nullable().optional(),
      reminderFired: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Некорректные данные диалога.' });
      return;
    }
    const updatedConv = store.updateConversation(conv.id, parsed.data);
    broadcastConversationEvent(updatedConv || conv, 'conversation:updated', { conversation: updatedConv });
    res.json({ conversation: serializeConversationForUser(updatedConv || conv, req.user!.id) });
  });

  app.post('/api/conversations/:id/pin', requireAuth, (req: AuthenticatedRequest, res) => {
    const conv = store.getConversationById(req.params.id);
    if (!conv) {
      res.status(404).json({ error: 'Диалог не найден.' });
      return;
    }
    if (!store.hasConversationAccess(conv, req.user!.id)) {
      res.status(403).json({ error: 'Нет доступа к этому диалогу.' });
      return;
    }
    const messageId = typeof req.body?.messageId === 'string' ? req.body.messageId : null;
    if (messageId) {
      const target = store.getMessageById(messageId);
      if (!target || target.conversationId !== conv.id) {
        res.status(404).json({ error: 'Сообщение для закрепления не найдено.' });
        return;
      }
    }
    store.setPinnedMessage(conv.id, messageId);
    const updatedConv = store.getConversationById(conv.id);
    broadcastConversationEvent(updatedConv || conv, 'conversation:updated', { conversation: updatedConv });
    res.json({ conversation: serializeConversationForUser(updatedConv || conv, req.user!.id), pinnedMessageId: messageId });
  });

  app.post('/api/conversations/:id/forward', requireAuth, (req: AuthenticatedRequest, res) => {
    const sourceConv = store.getConversationById(req.params.id);
    if (!sourceConv) {
      res.status(404).json({ error: 'Исходный диалог не найден.' });
      return;
    }
    if (!store.hasConversationAccess(sourceConv, req.user!.id)) {
      res.status(403).json({ error: 'Нет доступа к этому диалогу.' });
      return;
    }
    const schema = z.object({
      messageId: z.string().min(1),
      targetConversationIds: z.array(z.string().min(1)).min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Выберите получателей для пересылки.' });
      return;
    }
    const srcMsg = store.getMessageById(parsed.data.messageId);
    if (!srcMsg || srcMsg.conversationId !== sourceConv.id) {
      res.status(404).json({ error: 'Сообщение не найдено.' });
      return;
    }

    const created: Message[] = [];
    const nowIso = new Date().toISOString();
    const timeLabel = nowTimeLabel();
    for (const targetId of parsed.data.targetConversationIds) {
      const targetConv = store.getConversationById(targetId);
      if (!targetConv) continue;
      if (!getOrgRole(store, req.user!.id, targetConv.organizationId)) continue;
      if (targetConv.status === 'done') continue;

      const fwdMsg: Message = {
        id: `msg_${crypto.randomUUID().slice(0, 12)}`,
        conversationId: targetConv.id,
        organizationId: targetConv.organizationId,
        direction: 'out',
        senderUserId: req.user!.id,
        senderName: req.user!.name,
        text: srcMsg.text || (srcMsg.voice ? 'Голосовое сообщение' : ''),
        attachment: srcMsg.attachment ? { ...srcMsg.attachment } : null,
        stickerId: srcMsg.stickerId ?? null,
        stickerUrl: srcMsg.stickerUrl ?? null,
        stickerAnimated: srcMsg.stickerAnimated ?? false,
        stickerMimeType: srcMsg.stickerMimeType ?? null,
        forwarded: true,
        deliveryStatus: whatsapp.getStatus().configured ? 'sent' : 'local_simulated',
        createdAt: nowIso,
        timeLabel,
      };
      store.addMessage(fwdMsg);
      const updated = store.updateConversation(targetConv.id, { lastActivityLabel: timeLabel });
      hub.broadcastToOrg(targetConv.organizationId, 'message:new', { message: fwdMsg, conversation: updated });
      created.push(fwdMsg);
    }

    res.status(201).json({ forwardedCount: created.length, messages: created });
  });

  // ===========================================================================
  // 6. Transfers (15s Authoritative Deadline & Single Visible Notification)
  // ===========================================================================
  app.post('/api/conversations/:id/transfer', requireAuth, (req: AuthenticatedRequest, res) => {
    const conv = store.getConversationById(req.params.id);
    if (!conv) {
      res.status(404).json({ error: 'Диалог не найден.' });
      return;
    }
    if (!getOrgRole(store, req.user!.id, conv.organizationId)) {
      res.status(403).json({ error: 'Нет доступа к этой организации.' });
      return;
    }
    const schema = z.object({
      toUserId: z.string().min(1),
      timeoutMs: z.number().int().min(500).max(60_000).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Выберите сотрудника для передачи.' });
      return;
    }
    const result = transfers.requestTransfer({
      conversationId: conv.id,
      fromUser: req.user!,
      toUserId: parsed.data.toUserId,
      timeoutMs: process.env.NODE_ENV === 'test' ? parsed.data.timeoutMs : undefined,
    });
    if (result.error) {
      res.status(result.status || 400).json({ error: result.error });
      return;
    }
    res.status(201).json({ transfer: result.transfer });
  });

  app.post('/api/transfers/:transferId/accept', requireAuth, (req: AuthenticatedRequest, res) => {
    const result = transfers.acceptTransfer(req.params.transferId, req.user!);
    if (result.error) {
      res.status(result.status || 400).json({ error: result.error });
      return;
    }
    const conv = store.getConversationById(result.transfer!.conversationId);
    res.json({ transfer: result.transfer, message: result.message, conversation: conv });
  });

  app.post('/api/transfers/:transferId/reject', requireAuth, (req: AuthenticatedRequest, res) => {
    const result = transfers.rejectTransfer(req.params.transferId, req.user!);
    if (result.error) {
      res.status(result.status || 400).json({ error: result.error });
      return;
    }
    const conv = store.getConversationById(result.transfer!.conversationId);
    res.json({ transfer: result.transfer, conversation: conv });
  });

  app.get('/api/conversations/:id/transfer-audit', requireAuth, (req: AuthenticatedRequest, res) => {
    const conv = store.getConversationById(req.params.id);
    if (!conv) {
      res.status(404).json({ error: 'Диалог не найден.' });
      return;
    }
    if (!getOrgRole(store, req.user!.id, conv.organizationId)) {
      res.status(403).json({ error: 'Нет доступа к этой организации.' });
      return;
    }
    transfers.sweepExpired();
    res.json({ audit: store.getTransferAuditForConversation(conv.id) });
  });

  // ===========================================================================
  // 7. Media Storage & 20s Video Validation
  // ===========================================================================
  app.post('/api/organizations/:orgId/media', requireAuth, upload.single('file'), async (req: AuthenticatedRequest, res) => {
    const { orgId } = req.params;
    if (!getOrgRole(store, req.user!.id, orgId)) {
      res.status(403).json({ error: 'Нет доступа к этой организации.' });
      return;
    }
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Файл не передан.' });
      return;
    }

    const rawMime = file.mimetype || 'application/octet-stream';
    let mime = rawMime.split(';')[0].trim().toLowerCase();
    const origExt = path.extname(file.originalname).toLowerCase();
    const isCircleFileName = /^circle-\d+\.(webm|mp4|mov|mkv)$/i.test(file.originalname);
    const isVoiceFileName = /^voice-\d+\.(webm|ogg|oga|m4a|mp4|mp3|wav|aac)$/i.test(file.originalname);
    const isVideoNoteUpload =
      req.body?.mediaPurpose === 'video_note' ||
      req.body?.isVideoNote === '1' ||
      req.body?.isVideoNote === 'true' ||
      isCircleFileName;

    let kind: MediaAttachment['kind'];
    if (isVideoNoteUpload) {
      kind = 'video';
      if (!ALLOWED_VIDEO_MIME.has(mime) || mime === 'video/x-matroska') {
        mime = origExt === '.mp4' || origExt === '.mov' ? 'video/mp4' : 'video/webm';
      }
    } else if (ALLOWED_IMAGE_MIME.has(mime)) {
      kind = 'image';
    } else if (ALLOWED_AUDIO_MIME.has(mime) || isVoiceFileName || origExt.match(/\.(ogg|oga|m4a|mp3|wav|aac)$/i)) {
      kind = 'voice';
    } else if (ALLOWED_VIDEO_MIME.has(mime) || origExt.match(/\.(mp4|webm|mov|m4v)$/i)) {
      kind = 'video';
      if (!ALLOWED_VIDEO_MIME.has(mime) || mime === 'video/x-matroska') {
        mime = origExt === '.mp4' || origExt === '.mov' || origExt === '.m4v' ? 'video/mp4' : 'video/webm';
      }
    } else if (ALLOWED_DOC_MIME.has(mime) || origExt.match(/\.(pdf|docx?|xlsx?|csv|txt|zip|pptx?)$/i)) {
      kind = 'document';
    } else {
      res.status(400).json({ error: `Формат файла «${rawMime}» не поддерживается.` });
      return;
    }

    let durationSeconds: number | null = null;
    if (kind === 'voice') {
      const clientDuration = req.body?.durationSeconds ? Number(req.body.durationSeconds) : null;
      durationSeconds = clientDuration && Number.isFinite(clientDuration) && clientDuration > 0
        ? Math.min(300, Number(clientDuration.toFixed(1)))
        : 1;
    } else if (kind === 'video') {
      const maxAllowedSeconds = isVideoNoteUpload ? 60 : MAX_VIDEO_SECONDS;
      const parsedFromBinary = parseVideoDurationSeconds(file.buffer, mime);
      const clientDuration = req.body?.durationSeconds ? Number(req.body.durationSeconds) : null;
      durationSeconds = parsedFromBinary ?? (clientDuration && Number.isFinite(clientDuration) ? Number(clientDuration.toFixed(2)) : null);

      if (durationSeconds === null || durationSeconds <= 0) {
        res.status(400).json({
          error: isVideoNoteUpload
            ? 'Не удалось определить длительность видеокружка.'
            : 'Не удалось определить длительность видео. Загрузите корректный MP4 или WebM файл до 20 секунд.',
        });
        return;
      }

      // Enforce authoritative ceiling — reject, never truncate!
      if (durationSeconds > maxAllowedSeconds) {
        res.status(400).json({
          error: `Видео длится ${Math.ceil(durationSeconds)} сек и превышает допустимый лимит ${maxAllowedSeconds} секунд.`,
          code: 'VIDEO_DURATION_EXCEEDED',
          maxSeconds: maxAllowedSeconds,
          actualSeconds: durationSeconds,
        });
        return;
      }
    }

    const ext =
      path.extname(file.originalname) ||
      (kind === 'voice' ? '.webm' : kind === 'video' ? '.mp4' : kind === 'image' ? '.png' : '.bin');
    const stored = await storage.put(file.buffer, ext, mime);
    const mediaId = `med_${crypto.randomUUID().slice(0, 12)}`;
    const thumbnailUrl =
      typeof req.body?.thumbnailDataUrl === 'string' && req.body.thumbnailDataUrl.startsWith('data:image/')
        ? req.body.thumbnailDataUrl.slice(0, 180_000)
        : null;

    const attachment: MediaAttachment = {
      id: mediaId,
      organizationId: orgId,
      uploadedByUserId: req.user!.id,
      kind,
      fileName: Buffer.from(file.originalname, 'latin1').toString('utf8').replace(/[<>:"/\\|?*]/g, '_') || `file${ext}`,
      mimeType: mime,
      sizeBytes: stored.sizeBytes,
      durationSeconds,
      storageDriver: stored.storageDriver,
      storageKey: stored.storageKey,
      url: `/api/media/${mediaId}`,
      thumbnailUrl,
      ...(kind === 'video' && isVideoNoteUpload ? { isVideoNote: true } : {}),
      createdAt: new Date().toISOString(),
    };

    store.addMedia(attachment);
    res.status(201).json({ attachment });
  });

  // Authorized media streaming with HTTP Range support for real video seeking
  app.get('/api/media/:mediaId', requireAuth, async (req: AuthenticatedRequest, res) => {
    const media = store.getMediaById(req.params.mediaId);
    if (!media) {
      res.status(404).json({ error: 'Файл не найден.' });
      return;
    }
    if (!getOrgRole(store, req.user!.id, media.organizationId)) {
      res.status(403).json({ error: 'Нет доступа к файлу другой организации.' });
      return;
    }
    const buf = await storage.getBuffer(media.storageKey);
    if (!buf) {
      res.status(404).json({ error: 'Содержимое файла не найдено в хранилище.' });
      return;
    }

    const download = req.query.download === '1';
    if (download) {
      res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(media.fileName)}`);
    }
    let contentType = media.mimeType || 'application/octet-stream';
    if (contentType === 'application/octet-stream' || contentType === 'video/x-matroska') {
      const lowerName = media.fileName.toLowerCase();
      if (lowerName.endsWith('.webm')) contentType = 'video/webm';
      else if (lowerName.endsWith('.mp4') || lowerName.endsWith('.mov')) contentType = 'video/mp4';
    }
    res.setHeader('Content-Type', contentType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');

    const range = req.headers.range;
    if (range) {
      const match = /bytes=(\d*)-(\d*)/.exec(range);
      if (match) {
        const start = match[1] ? Number(match[1]) : 0;
        const end = match[2] ? Math.min(Number(match[2]), buf.length - 1) : buf.length - 1;
        if (start <= end && start < buf.length) {
          res.status(206);
          res.setHeader('Content-Range', `bytes ${start}-${end}/${buf.length}`);
          res.setHeader('Content-Length', String(end - start + 1));
          res.end(buf.subarray(start, end + 1));
          return;
        }
      }
    }

    res.setHeader('Content-Length', String(buf.length));
    res.end(buf);
  });

  // ===========================================================================
  // 8. Quick Replies & Emoji Preferences
  // ===========================================================================
  app.put('/api/organizations/:orgId/quick-replies', requireAuth, (req: AuthenticatedRequest, res) => {
    const { orgId } = req.params;
    if (!getOrgRole(store, req.user!.id, orgId)) {
      res.status(403).json({ error: 'Нет доступа к этой организации.' });
      return;
    }
    const schema = z.object({
      phrases: z.array(z.string().trim().min(1).max(1000)).max(50),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Некорректный список быстрых фраз.' });
      return;
    }
    const nowIso = new Date().toISOString();
    const replies = parsed.data.phrases.map((text) => ({
      id: `qr_${crypto.randomUUID().slice(0, 10)}`,
      organizationId: orgId,
      text,
      createdAt: nowIso,
    }));
    store.replaceQuickRepliesForOrg(orgId, replies);
    res.json({ quickReplies: replies });
  });

  app.get('/api/emojis/preferences', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ emojiPreferences: store.getEmojiPrefs(req.user!.id) });
  });

  app.put('/api/emojis/preferences', requireAuth, (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      recent: z.array(z.string()).max(60).optional(),
      frequent: z.record(z.string(), z.number().int().min(0)).optional(),
      favorites: z.array(z.string()).max(60).optional(),
      skinTone: z.string().max(12).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Некорректные настройки эмодзи.' });
      return;
    }
    const updated = store.updateEmojiPrefs(req.user!.id, parsed.data);
    res.json({ emojiPreferences: updated });
  });

  // ===========================================================================
  // 9. Stickers, Custom Packs & WhatsApp Sticker Import
  // ===========================================================================
  app.get('/api/stickers', requireAuth, (req: AuthenticatedRequest, res) => {
    const userId = req.user!.id;
    res.json({
      packs: store.getStickerPacksForUser(userId),
      stickers: store.getStickersForUser(userId),
      userState: store.getUserStickerState(userId),
      whatsappImportNote:
        'Прямая синхронизация личной библиотеки стикеров WhatsApp с телефона недоступна по правилам безопасности Meta/WhatsApp. Поддерживается ручной импорт совместимых файлов .webp и архивов наборов (.wastickers / .zip).',
    });
  });

  app.post('/api/stickers/packs', requireAuth, (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      name: z.string().trim().min(1).max(60),
      author: z.string().trim().max(60).default(req.user!.name),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Укажите название набора стикеров.' });
      return;
    }
    const nowIso = new Date().toISOString();
    const pack = {
      id: `pack_${crypto.randomUUID().slice(0, 10)}`,
      userId: req.user!.id,
      organizationId: null,
      name: parsed.data.name,
      author: parsed.data.author,
      source: 'custom' as const,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    store.addStickerPack(pack);
    res.status(201).json({ pack });
  });

  app.patch('/api/stickers/packs/:packId', requireAuth, (req: AuthenticatedRequest, res) => {
    const pack = store.getStickerPackById(req.params.packId);
    if (!pack || pack.userId !== req.user!.id || pack.source === 'builtin') {
      res.status(403).json({ error: 'Можно переименовывать только собственные наборы стикеров.' });
      return;
    }
    const schema = z.object({ name: z.string().trim().min(1).max(60) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Некорректное название набора.' });
      return;
    }
    const updated = store.updateStickerPack(pack.id, { name: parsed.data.name });
    res.json({ pack: updated });
  });

  app.delete('/api/stickers/packs/:packId', requireAuth, (req: AuthenticatedRequest, res) => {
    const pack = store.getStickerPackById(req.params.packId);
    if (!pack || pack.userId !== req.user!.id || pack.source === 'builtin') {
      res.status(403).json({ error: 'Можно удалять только собственные наборы стикеров.' });
      return;
    }
    store.deleteStickerPack(pack.id);
    res.json({ deleted: true });
  });

  app.post('/api/stickers', requireAuth, upload.single('file'), async (req: AuthenticatedRequest, res) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Файл стикера не передан.' });
      return;
    }
    const isAnimated = req.body?.isAnimated === 'true' || file.mimetype === 'video/webm' || file.mimetype === 'image/gif' || isAnimatedWebpBuffer(file.buffer);
    const allowedStickerMimes = new Set(['image/webp', 'image/png', 'image/gif', 'video/webm']);
    if (!allowedStickerMimes.has(file.mimetype)) {
      res.status(400).json({ error: 'Для стикера поддерживаются форматы WebP, PNG, GIF и анимированный WebM.' });
      return;
    }

    if (file.size > MAX_STICKER_BYTES) {
      res.status(400).json({
        error: `Размер стикера (${Math.round(file.size / 1024)} КБ) превышает лимит 550 КБ для мессенджеров.`,
      });
      return;
    }

    let durationSeconds: number | null = null;
    if (isAnimated && file.mimetype === 'video/webm') {
      const binDur = parseVideoDurationSeconds(file.buffer, file.mimetype);
      const cliDur = req.body?.durationSeconds ? Number(req.body.durationSeconds) : null;
      durationSeconds = binDur ?? (cliDur && Number.isFinite(cliDur) ? cliDur : null);
      if (durationSeconds && durationSeconds > MAX_ANIMATED_STICKER_SECONDS) {
        res.status(400).json({
          error: `Анимированный стикер не может быть длиннее ${MAX_ANIMATED_STICKER_SECONDS} секунд (обычные видео до 20 сек отправляйте как видеовложение).`,
        });
        return;
      }
    }

    let packId = typeof req.body?.packId === 'string' && req.body.packId ? req.body.packId : '';
    const existingPack = packId ? store.getStickerPackById(packId) : undefined;
    if (!existingPack || (existingPack.userId !== req.user!.id && existingPack.source !== 'custom')) {
      // Ensure user has a default "Мои стикеры" pack
      let myPack = store
        .getStickerPacksForUser(req.user!.id)
        .find((p) => p.userId === req.user!.id && p.source === 'custom');
      if (!myPack) {
        const nowIso = new Date().toISOString();
        myPack = {
          id: `pack_${crypto.randomUUID().slice(0, 10)}`,
          userId: req.user!.id,
          organizationId: null,
          name: 'Мои стикеры',
          author: req.user!.name,
          source: 'custom',
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        store.addStickerPack(myPack);
      }
      packId = myPack.id;
    }

    const ext = file.mimetype === 'video/webm' ? '.webm' : file.mimetype === 'image/png' ? '.png' : file.mimetype === 'image/gif' ? '.gif' : '.webp';
    const stored = await storage.put(file.buffer, ext, file.mimetype);
    const stickerId = `stk_${crypto.randomUUID().slice(0, 10)}`;
    const sticker: Sticker = {
      id: stickerId,
      userId: req.user!.id,
      organizationId: null,
      packId,
      name: (typeof req.body?.name === 'string' && req.body.name.trim()) || 'Мой стикер',
      mimeType: file.mimetype,
      isAnimated,
      durationSeconds,
      width: Number(req.body?.width) || 512,
      height: Number(req.body?.height) || 512,
      sizeBytes: stored.sizeBytes,
      storageKey: stored.storageKey,
      url: `/api/stickers/file/${stickerId}`,
      emojis: typeof req.body?.emojis === 'string' ? req.body.emojis.split(',').map((s: string) => s.trim()).filter(Boolean) : ['✨'],
      createdAt: new Date().toISOString(),
    };
    store.addSticker(sticker);

    if (req.body?.addToFavorites === 'true') {
      const st = store.getUserStickerState(req.user!.id);
      store.updateUserStickerState(req.user!.id, {
        favoriteIds: [sticker.id, ...st.favoriteIds.filter((x) => x !== sticker.id)],
      });
    }

    res.status(201).json({ sticker, packs: store.getStickerPacksForUser(req.user!.id) });
  });

  app.post('/api/stickers/import-whatsapp', requireAuth, upload.array('files', 30), async (req: AuthenticatedRequest, res) => {
    const files = (req.files as Express.Multer.File[]) || [];
    if (!files.length) {
      res.status(400).json({ error: 'Выберите .webp файлы или архив .wastickers / .zip.' });
      return;
    }

    const packName =
      (typeof req.body?.packName === 'string' && req.body.packName.trim()) ||
      `Импорт WhatsApp (${new Date().toLocaleDateString('ru-RU')})`;

    const nowIso = new Date().toISOString();
    const pack = {
      id: `pack_${crypto.randomUUID().slice(0, 10)}`,
      userId: req.user!.id,
      organizationId: null,
      name: packName.slice(0, 60),
      author: 'Импорт WhatsApp',
      source: 'whatsapp_import' as const,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const imported: Sticker[] = [];
    const skipped: string[] = [];

    const ingestWebp = async (name: string, buf: Buffer) => {
      if (buf.byteLength > MAX_STICKER_BYTES) {
        skipped.push(`${name}: превышает лимит 550 КБ`);
        return;
      }
      if (!isValidWebpBuffer(buf)) {
        skipped.push(`${name}: не является корректным WebP-стикером`);
        return;
      }
      const stored = await storage.put(buf, '.webp', 'image/webp');
      const stickerId = `stk_${crypto.randomUUID().slice(0, 10)}`;
      const sticker: Sticker = {
        id: stickerId,
        userId: req.user!.id,
        organizationId: null,
        packId: pack.id,
        name: path.basename(name, path.extname(name)).slice(0, 40) || 'Стикер WA',
        mimeType: 'image/webp',
        isAnimated: isAnimatedWebpBuffer(buf),
        width: 512,
        height: 512,
        sizeBytes: stored.sizeBytes,
        storageKey: stored.storageKey,
        url: `/api/stickers/file/${stickerId}`,
        emojis: ['💬'],
        createdAt: new Date().toISOString(),
      };
      imported.push(sticker);
    };

    for (const file of files) {
      const lower = file.originalname.toLowerCase();
      if (lower.endsWith('.webp')) {
        await ingestWebp(file.originalname, file.buffer);
      } else if (lower.endsWith('.zip') || lower.endsWith('.wastickers')) {
        if (file.size > 5 * 1024 * 1024) {
          skipped.push(`${file.originalname}: архив больше 5 МБ`);
          continue;
        }
        try {
          const entries = unzipSync(new Uint8Array(file.buffer));
          const names = Object.keys(entries);
          if (names.length > 40) {
            skipped.push(`${file.originalname}: слишком много файлов в архиве (макс. 40)`);
            continue;
          }
          for (const entryName of names) {
            if (entryName.includes('..') || entryName.startsWith('/')) continue;
            if (!entryName.toLowerCase().endsWith('.webp')) continue;
            await ingestWebp(path.basename(entryName), Buffer.from(entries[entryName]));
          }
        } catch {
          skipped.push(`${file.originalname}: повреждённый или неподдерживаемый архив`);
        }
      } else {
        skipped.push(`${file.originalname}: поддерживаются только .webp, .wastickers и .zip`);
      }
    }

    if (!imported.length) {
      res.status(400).json({
        error: 'Не удалось импортировать ни одного валидного WebP-стикера.',
        skipped,
      });
      return;
    }

    store.addStickerPack(pack);
    for (const s of imported) store.addSticker(s);
    res.status(201).json({ pack, imported, skipped });
  });

  app.get('/api/stickers/file/:stickerId', requireAuth, async (req: AuthenticatedRequest, res) => {
    const sticker = store.getStickerById(req.params.stickerId);
    if (!sticker) {
      res.status(404).json({ error: 'Стикер не найден.' });
      return;
    }
    const pack = store.getStickerPackById(sticker.packId);
    const visibleInConversation = store.getOrganizationsForUser(req.user!.id, true).some((org) =>
      store.getConversationsForOrg(org.id).some((c) => store.getMessagesForConversation(c.id).some((m) => m.stickerId === sticker.id))
    );
    if (pack?.source !== 'builtin' && sticker.userId !== req.user!.id && !visibleInConversation) {
      res.status(403).json({ error: 'Нет доступа к личному стикеру другого пользователя.' });
      return;
    }
    const buf = await storage.getBuffer(sticker.storageKey);
    if (!buf) {
      res.status(404).json({ error: 'Файл стикера не найден.' });
      return;
    }
    res.setHeader('Content-Type', sticker.mimeType);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.end(buf);
  });

  app.patch('/api/stickers/:stickerId', requireAuth, (req: AuthenticatedRequest, res) => {
    const sticker = store.getStickerById(req.params.stickerId);
    if (!sticker || sticker.userId !== req.user!.id) {
      res.status(403).json({ error: 'Можно изменять только собственные стикеры.' });
      return;
    }
    const schema = z.object({
      name: z.string().trim().min(1).max(40).optional(),
      packId: z.string().min(1).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Некорректные данные стикера.' });
      return;
    }
    const updated = store.updateSticker(sticker.id, parsed.data);
    res.json({ sticker: updated });
  });

  app.delete('/api/stickers/:stickerId', requireAuth, async (req: AuthenticatedRequest, res) => {
    const sticker = store.getStickerById(req.params.stickerId);
    if (!sticker || sticker.userId !== req.user!.id) {
      res.status(403).json({ error: 'Можно удалять только собственные стикеры.' });
      return;
    }
    await storage.delete(sticker.storageKey);
    store.deleteSticker(sticker.id);
    res.json({ deleted: true });
  });

  app.post('/api/stickers/:stickerId/favorite', requireAuth, (req: AuthenticatedRequest, res) => {
    const sticker = store.getStickerById(req.params.stickerId);
    if (!sticker) {
      res.status(404).json({ error: 'Стикер не найден.' });
      return;
    }
    const st = store.getUserStickerState(req.user!.id);
    const exists = st.favoriteIds.includes(sticker.id);
    const favoriteIds = exists ? st.favoriteIds.filter((id) => id !== sticker.id) : [sticker.id, ...st.favoriteIds];
    const updated = store.updateUserStickerState(req.user!.id, { favoriteIds });
    res.json({ userState: updated, isFavorite: !exists });
  });

  // ===========================================================================
  // 10. Broadcasts (Dedicated Organization-Level Feature with Explicit Confirmation)
  // ===========================================================================
  app.get('/api/organizations/:orgId/broadcasts', requireAuth, (req: AuthenticatedRequest, res) => {
    const { orgId } = req.params;
    if (!getOrgRole(store, req.user!.id, orgId)) {
      res.status(403).json({ error: 'Нет доступа к этой организации.' });
      return;
    }
    res.json({
      broadcasts: store.getBroadcastsForOrg(orgId),
      whatsapp: whatsapp.getStatus(),
    });
  });

  app.post('/api/organizations/:orgId/broadcasts', requireAuth, async (req: AuthenticatedRequest, res) => {
    const { orgId } = req.params;
    const role = getOrgRole(store, req.user!.id, orgId);
    if (!role) {
      res.status(403).json({ error: 'Нет доступа к этой организации.' });
      return;
    }
    const schema = z.object({
      text: z.string().trim().min(1, 'Введите текст рассылки').max(4000),
      recipientConversationIds: z.array(z.string().min(1)).min(1, 'Выберите хотя бы одного получателя'),
      templateName: z.string().trim().max(120).optional().nullable(),
      attachmentId: z.string().optional().nullable(),
      confirmed: z.literal(true, { error: 'Требуется явное подтверждение отправки рассылки.' }),
      policyAccepted: z.literal(true, {
        error: 'Подтвердите согласие получателей и соответствие правилам WhatsApp Business.',
      }),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Некорректные параметры рассылки.' });
      return;
    }

    let attachment: MediaAttachment | null = null;
    if (parsed.data.attachmentId) {
      const media = store.getMediaById(parsed.data.attachmentId);
      if (!media || media.organizationId !== orgId) {
        res.status(403).json({ error: 'Вложение недоступно для этой организации.' });
        return;
      }
      attachment = media;
    }

    const validTargets = parsed.data.recipientConversationIds
      .map((id) => store.getConversationById(id))
      .filter((c): c is NonNullable<typeof c> => Boolean(c && c.organizationId === orgId));

    if (!validTargets.length) {
      res.status(400).json({ error: 'Не найдено допустимых получателей в выбранной организации.' });
      return;
    }

    const waStatus = whatsapp.getStatus();
    const broadcastId = `bc_${crypto.randomUUID().slice(0, 10)}`;
    const nowIso = new Date().toISOString();
    const timeLabel = nowTimeLabel();
    const recipients: BroadcastRecipient[] = [];

    for (const conv of validTargets) {
      const sendRes = await whatsapp.sendTemplateBroadcast(
        conv.phone || '',
        parsed.data.templateName || '',
        parsed.data.text
      );
      recipients.push({
        id: `bcr_${crypto.randomUUID().slice(0, 10)}`,
        broadcastId,
        conversationId: conv.id,
        contactName: conv.name,
        phone: conv.phone,
        status: sendRes.deliveryStatus,
        errorMessage: sendRes.error ?? null,
        updatedAt: nowIso,
      });

      const msg: Message = {
        id: `msg_${crypto.randomUUID().slice(0, 12)}`,
        conversationId: conv.id,
        organizationId: orgId,
        direction: 'out',
        senderUserId: req.user!.id,
        senderName: `${req.user!.name} (Рассылка)`,
        text: parsed.data.text,
        attachment,
        deliveryStatus: sendRes.deliveryStatus,
        createdAt: nowIso,
        timeLabel,
      };
      store.addMessage(msg);
      const updatedConv = store.updateConversation(conv.id, {
        unreadCount: 0,
        lastActivityLabel: timeLabel,
      });
      hub.broadcastToOrg(orgId, 'message:new', { message: msg, conversation: updatedConv });
    }

    const broadcast = {
      id: broadcastId,
      organizationId: orgId,
      createdByUserId: req.user!.id,
      createdByName: req.user!.name,
      text: parsed.data.text,
      templateName: parsed.data.templateName ?? null,
      attachment,
      mode: waStatus.mode,
      recipientCount: recipients.length,
      recipients,
      createdAt: nowIso,
    };

    store.addBroadcast(broadcast);
    hub.broadcastToOrg(orgId, 'broadcast:completed', { broadcast });
    res.status(201).json({ broadcast });
  });

  // ===========================================================================
  // 11. Official WhatsApp Business Platform Webhooks
  // ===========================================================================
  app.get('/api/whatsapp/webhook', (req, res) => {
    const mode = typeof req.query['hub.mode'] === 'string' ? req.query['hub.mode'] : undefined;
    const token = typeof req.query['hub.verify_token'] === 'string' ? req.query['hub.verify_token'] : undefined;
    const challenge = typeof req.query['hub.challenge'] === 'string' ? req.query['hub.challenge'] : undefined;
    const verified = whatsapp.verifyWebhookChallenge(mode, token, challenge);
    if (verified) {
      res.status(200).send(verified);
      return;
    }
    res.status(403).json({ error: 'Webhook verification failed.' });
  });

  app.post('/api/whatsapp/webhook', (req, res) => {
    const rawBody = (req as express.Request & { rawBody?: Buffer }).rawBody || Buffer.from(JSON.stringify(req.body || {}));
    const sig = typeof req.headers['x-hub-signature-256'] === 'string' ? req.headers['x-hub-signature-256'] : undefined;
    if (!whatsapp.verifyWebhookSignature(rawBody, sig)) {
      res.status(401).json({ error: 'Invalid webhook signature.' });
      return;
    }

    const entries = Array.isArray(req.body?.entry) ? req.body.entry : [];
    let processed = 0;

    for (const entry of entries) {
      const changes = Array.isArray(entry?.changes) ? entry.changes : [];
      for (const change of changes) {
        const value = change?.value;
        const incomingMessages = Array.isArray(value?.messages) ? value.messages : [];
        for (const m of incomingMessages) {
          const eventId = String(m.id || '');
          if (!eventId || store.hasProcessedWebhook(eventId)) continue;
          store.markWebhookProcessed(eventId);
          processed++;

          const fromPhone = String(m.from || '');
          const textBody = m.text?.body || (m.type === 'sticker' ? '[Стикер WhatsApp]' : `[${m.type || 'сообщение'}]`);
          const org = store.getOrganizationsForUser('u_admin', false)[0];
          if (!org) continue;
          const convs = store.getConversationsForOrg(org.id);
          const matched = convs.find((c) => c.phone.replace(/[^\d]/g, '') === fromPhone.replace(/[^\d]/g, '')) || convs[0];
          if (!matched) continue;

          const timeLabel = nowTimeLabel();
          const msg: Message = {
            id: `msg_${crypto.randomUUID().slice(0, 12)}`,
            conversationId: matched.id,
            organizationId: matched.organizationId,
            direction: 'in',
            text: textBody,
            createdAt: new Date().toISOString(),
            timeLabel,
          };
          store.addMessage(msg);
          const updated = store.updateConversation(matched.id, {
            status: 'open', // Reopen completed conversation on new incoming message
            unreadCount: matched.unreadCount + 1,
            lastActivityLabel: timeLabel,
          });
          hub.broadcastToOrg(matched.organizationId, 'message:new', { message: msg, conversation: updated });
        }
      }
    }

    res.status(200).json({ received: true, processed });
  });

  // ===========================================================================
  // 12. AI Technical Support (Gemini + FAQ fallback + Telegram escalation)
  // ===========================================================================
  const supportRateWindowMs = 60_000;
  const supportRateMax = 15;
  const supportRateBuckets = new Map<string, number[]>();

  const supportAskSchema = z.object({
    sessionId: z.string().trim().min(4).max(80).optional(),
    question: z.string().trim().min(2, 'Введите вопрос (минимум 2 символа).').max(2000, 'Вопрос слишком длинный (максимум 2000 символов).'),
    escalate: z.boolean().optional().default(false),
    history: z
      .array(
        z.object({
          role: z.enum(['user', 'assistant', 'operator']),
          text: z.string().trim().min(1).max(1500),
        })
      )
      .max(6)
      .optional()
      .default([]),
  });

  const supportFeedbackSchema = z.object({
    ticketId: z.string().trim().regex(/^SUP-[A-F0-9]{6}$/i, 'Некорректный ID тикета.'),
    helpful: z.boolean(),
  });

  app.get('/api/support/status', (_req, res) => {
    res.json(aiSupport.getStatus());
  });

  app.get('/api/support/history', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const sessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId.trim() : '';
    if (!sessionId || sessionId.length < 4 || sessionId.length > 80) {
      res.json({ messages: [] });
      return;
    }
    const messages = await aiSupport.getHistory(sessionId);
    res.json({ messages });
  });

  app.get('/api/support/stream', (req, res) => {
    const sessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId.trim() : '';
    if (!sessionId || sessionId.length < 4 || sessionId.length > 80) {
      res.status(400).json({ error: 'Invalid sessionId.' });
      return;
    }

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    res.write(': connected\n\n');

    const unsubscribe = aiSupport.subscribeSession(sessionId, (msg) => {
      res.write(`event: message\ndata: ${JSON.stringify(msg)}\n\n`);
    });

    const heartbeat = setInterval(() => {
      res.write(': ping\n\n');
    }, 25_000);
    heartbeat.unref?.();

    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
      res.end();
    });
  });

  app.post('/api/support/feedback', async (req, res) => {
    const parsed = supportFeedbackSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Некорректный запрос.' });
      return;
    }
    const result = await aiSupport.submitFeedback({
      ticketId: parsed.data.ticketId.toUpperCase(),
      helpful: parsed.data.helpful,
    });
    res.json(result);
  });

  app.post('/api/support/telegram/webhook', async (req, res) => {
    const secretHeader =
      typeof req.headers['x-telegram-bot-api-secret-token'] === 'string'
        ? req.headers['x-telegram-bot-api-secret-token']
        : undefined;
    if (!aiSupport.getTelegramNotifier().verifyWebhookSecret(secretHeader)) {
      res.status(401).json({ error: 'Invalid Telegram webhook secret.' });
      return;
    }
    try {
      const outcome = await aiSupport.handleTelegramWebhook(req.body || {});
      res.status(200).json({ ok: true, ...outcome });
    } catch (err) {
      console.error('[NEXUS AI SUPPORT] Telegram webhook error:', err);
      res.status(200).json({ ok: false });
    }
  });

  app.post('/api/support/ask', async (req, res) => {
    const parsed = supportAskSchema.safeParse(req.body);
    if (!parsed.success) {
      const firstError = parsed.error.issues[0]?.message || 'Некорректные данные запроса.';
      res.status(400).json({ error: firstError });
      return;
    }

    // Optional auth: attach real user profile when logged in
    let currentUser: { id: string; name: string; email?: string | null; username?: string | null } | undefined;
    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
    if (authHeader.startsWith('Bearer ')) {
      const payload = verifyToken(authHeader.slice(7).trim());
      if (payload) {
        const u = store.getUserById(payload.sub);
        if (u) {
          currentUser = { id: u.id, name: u.name, email: u.email, username: u.username ?? null };
        }
      }
    }

    // Simple per-user / per-IP sliding window rate limiter
    const rateKey = currentUser?.id || req.ip || 'anonymous';
    const nowMs = Date.now();
    const recent = (supportRateBuckets.get(rateKey) || []).filter((ts) => nowMs - ts < supportRateWindowMs);
    if (recent.length >= supportRateMax) {
      res.status(429).json({ error: 'Слишком много запросов в техподдержку. Подождите минуту и попробуйте снова.' });
      return;
    }
    recent.push(nowMs);
    supportRateBuckets.set(rateKey, recent);

    const result = await aiSupport.ask({
      sessionId: parsed.data.sessionId,
      question: parsed.data.question,
      history: parsed.data.history,
      escalate: parsed.data.escalate,
      user: currentUser,
    });

    res.json(result);
  });

  // ===========================================================================
  // 13. Telegram MTProto Bridge (Per-User Encrypted Session, Dialogs, Media, SSE)
  // ===========================================================================
  const resolveTokenUser = (req: express.Request): { id: string } | null => {
    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
    const queryToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
    const rawToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : queryToken;
    if (!rawToken) return null;
    const payload = verifyToken(rawToken);
    if (!payload) return null;
    const u = store.getUserById(payload.sub);
    return u ? { id: u.id } : null;
  };

  const sendTelegramError = (res: express.Response, err: unknown) => {
    const status = typeof (err as { status?: number })?.status === 'number' ? (err as { status: number }).status : 500;
    const message = err instanceof Error ? err.message : 'Ошибка Telegram.';
    const code = (err as { code?: string })?.code;
    res.status(status).json({ error: message, ...(code ? { code } : {}) });
  };

  app.get('/api/telegram/status', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const status = await telegramBridge.getStatus(req.user!.id);
      res.json(status);
    } catch (err) {
      sendTelegramError(res, err);
    }
  });

  app.post('/api/telegram/auth/send-code', requireAuth, async (req: AuthenticatedRequest, res) => {
    const schema = z.object({ phone: z.string().trim().min(8).max(32) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Введите корректный номер телефона (+7...).' });
      return;
    }
    try {
      const out = await telegramBridge.startAuth(req.user!.id, parsed.data.phone);
      res.json(out);
    } catch (err) {
      sendTelegramError(res, err);
    }
  });

  app.post('/api/telegram/auth/qr/start', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const out = await telegramBridge.startQrAuth(req.user!.id);
      res.json(out);
    } catch (err) {
      sendTelegramError(res, err);
    }
  });

  app.post('/api/telegram/auth/qr/poll', requireAuth, async (req: AuthenticatedRequest, res) => {
    const schema = z.object({ password: z.string().max(128).optional() });
    const parsed = schema.safeParse(req.body || {});
    try {
      const out = await telegramBridge.pollQrAuth(req.user!.id, parsed.success ? parsed.data.password : undefined);
      res.json(out);
    } catch (err) {
      sendTelegramError(res, err);
    }
  });

  app.post('/api/telegram/auth/verify', requireAuth, async (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      code: z.string().trim().max(16).optional().default(''),
      password: z.string().max(128).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success || (!parsed.data.code && !parsed.data.password)) {
      res.status(400).json({ error: 'Введите код из Telegram или облачный пароль.' });
      return;
    }
    try {
      const out = await telegramBridge.verifyAuth(req.user!.id, parsed.data.code, parsed.data.password);
      res.json(out);
    } catch (err) {
      sendTelegramError(res, err);
    }
  });

  app.post('/api/telegram/disconnect', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      await telegramBridge.disconnect(req.user!.id);
      res.json({ disconnected: true });
    } catch (err) {
      sendTelegramError(res, err);
    }
  });

  app.get('/api/telegram/dialogs', requireAuth, async (req: AuthenticatedRequest, res) => {
    const rawFilter = typeof req.query.filter === 'string' ? req.query.filter : 'all';
    const filter = (['all', 'users', 'groups', 'bots', 'channels'].includes(rawFilter) ? rawFilter : 'all') as
      | 'all'
      | 'users'
      | 'groups'
      | 'bots'
      | 'channels';
    const limit = Number(req.query.limit || 45);
    try {
      const dialogs = await telegramBridge.listDialogs(req.user!.id, filter, Number.isFinite(limit) ? limit : 45);
      res.json({ dialogs });
    } catch (err) {
      sendTelegramError(res, err);
    }
  });

  app.get('/api/telegram/dialogs/:peerId/messages', requireAuth, async (req: AuthenticatedRequest, res) => {
    const peerId = String(req.params.peerId || '').trim();
    const limit = Number(req.query.limit || 40);
    if (!peerId) {
      res.status(400).json({ error: 'Не указан ID чата.' });
      return;
    }
    try {
      const messages = await telegramBridge.getMessages(req.user!.id, peerId, Number.isFinite(limit) ? limit : 40);
      res.json({ messages });
    } catch (err) {
      sendTelegramError(res, err);
    }
  });

  app.post('/api/telegram/dialogs/:peerId/messages', requireAuth, async (req: AuthenticatedRequest, res) => {
    const peerId = String(req.params.peerId || '').trim();
    const schema = z.object({ text: z.string().trim().min(1, 'Введите сообщение.').max(4096) });
    const parsed = schema.safeParse(req.body);
    if (!peerId || !parsed.success) {
      res.status(400).json({ error: parsed.success ? 'Не указан ID чата.' : parsed.error.issues[0]?.message });
      return;
    }
    try {
      const message = await telegramBridge.sendMessage(req.user!.id, peerId, parsed.data.text);
      res.json({ message });
    } catch (err) {
      sendTelegramError(res, err);
    }
  });

  app.get('/api/telegram/media/:peerId/:messageId', async (req, res) => {
    const user = resolveTokenUser(req);
    if (!user) {
      res.status(401).json({ error: 'Требуется авторизация.' });
      return;
    }
    const peerId = String(req.params.peerId || '').trim();
    const messageId = Number(req.params.messageId);
    if (!peerId || !Number.isInteger(messageId) || messageId <= 0) {
      res.status(400).json({ error: 'Некорректные параметры медиа.' });
      return;
    }
    try {
      const media = await telegramBridge.downloadMedia(user.id, peerId, messageId);
      if (!media) {
        res.status(404).json({ error: 'Медиа не найдено.' });
        return;
      }
      res.setHeader('Content-Type', media.mimeType);
      res.setHeader('Cache-Control', 'private, max-age=300');
      if (req.query.download === '1' && media.fileName) {
        res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(media.fileName)}"`);
      }
      res.send(media.buffer);
    } catch (err) {
      sendTelegramError(res, err);
    }
  });

  app.get('/api/telegram/avatar/:peerId', async (req, res) => {
    const user = resolveTokenUser(req);
    if (!user) {
      res.status(401).end();
      return;
    }
    const peerId = String(req.params.peerId || '').trim();
    if (!peerId) {
      res.status(400).end();
      return;
    }
    const avatar = await telegramBridge.downloadAvatar(user.id, peerId);
    if (!avatar) {
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', avatar.mimeType);
    res.setHeader('Cache-Control', 'private, max-age=600');
    res.send(avatar.buffer);
  });

  app.get('/api/telegram/stream', (req, res) => {
    const user = resolveTokenUser(req);
    if (!user) {
      res.status(401).json({ error: 'Требуется авторизация.' });
      return;
    }
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    res.write(': connected\n\n');

    const unsubscribe = telegramBridge.subscribeUpdates(user.id, (msg) => {
      res.write(`event: message\ndata: ${JSON.stringify(msg)}\n\n`);
    });

    const heartbeat = setInterval(() => {
      res.write(': ping\n\n');
    }, 25_000);
    heartbeat.unref?.();

    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
      res.end();
    });
  });

  // Global error handler
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err instanceof multer.MulterError) {
      res.status(400).json({ error: `Ошибка загрузки файла: ${err.message}` });
      return;
    }
    console.error('[NEXUS API ERROR]', err);
    res.status(500).json({ error: 'Внутренняя ошибка сервера NEXUS.' });
  });

  return { app, store, hub, storage, transfers, whatsapp, aiSupport, telegramBridge };
}
