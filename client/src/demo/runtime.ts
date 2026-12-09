// Public sandbox: no network integration, real credentials, or shared customer data.
// Reuses the local application's domain store and transfer state machine.
import seed from './seed.json';
import { unzipSync } from 'fflate';
import { CoreStore } from '../../../server/src/db/coreStore';
import { TransferService } from '../../../server/src/services/transferService';
import type { DatabaseState, User, Message, Conversation, Sticker } from '../../../server/src/types';
import type { RealtimeHub } from '../../../server/src/realtime/wsHub';
import { isReactionEmoji, parsePreferencesPatch } from '../../../server/src/interactionPreferences';
import { matchFaqLocally } from '../../../server/src/support/knowledgeBase';

type Event = { type: string; organizationId?: string; payload: unknown };
const listeners = new Set<(event: Event) => void>();
const emit = (organizationId: string | undefined, type: string, payload: unknown) => {
  const event = structuredClone({ organizationId, type, payload });
  queueMicrotask(() => listeners.forEach((fn) => fn(event)));
};
const now = () => new Date().toISOString();
const id = (prefix: string) => `${prefix}_${crypto.randomUUID()}`;
const fail = (message: string, status = 400): never => { throw Object.assign(new Error(message), { status }); };
const whatsapp = { mode: 'dev_simulated', configured: false, apiVersion: 'demo', missingRequirements: ['Публичное демо: сообщения не отправляются в WhatsApp'] };
let db: IDBDatabase | undefined;
let saving = Promise.resolve();
const ready = new Promise<DatabaseState>((resolve) => {
  const fallback = () => resolve(structuredClone(seed) as DatabaseState);
  try {
    const request = indexedDB.open('nexus-public-demo-v1', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('state');
    request.onerror = fallback;
    request.onsuccess = () => {
      db = request.result;
      const get = db.transaction('state').objectStore('state').get('workspace');
      get.onsuccess = () => resolve(get.result || structuredClone(seed));
      get.onerror = fallback;
    };
  } catch { fallback(); }
});
const storeReady = ready.then((state) => new CoreStore(state, (value) => {
  const snapshot = structuredClone(value);
  saving = saving.catch(() => {}).then(() => new Promise<void>((resolve, reject) => {
    if (!db) { resolve(); return; }
    const tx = db.transaction('state', 'readwrite');
    tx.objectStore('state').put(snapshot, 'workspace');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(new Error('Недостаточно места для демоданных в браузере.'));
  }));
  // Keep subsequent writes usable after a browser quota error.
  void saving.catch(() => {});
}));
const hub = { broadcastToOrg: emit } as unknown as RealtimeHub;
const transferReady = storeReady.then((store) => new TransferService(store, hub));
const safeUser = ({ passwordHash: _, ...user }: User) => user;
const readFile = (file: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(new Error('Не удалось прочитать файл'));
  reader.readAsDataURL(file);
});

export function subscribeDemo(fn: (event: Event) => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export async function demoRequest(path: string, init: RequestInit = {}): Promise<unknown> {
  const store = await storeReady;
  const transfers = await transferReady;
  transfers.sweepExpired();
  const url = new URL(path, 'https://demo.invalid');
  const parts = url.pathname.split('/').filter(Boolean).slice(1);
  const method = init.method || 'GET';
  const form = init.body instanceof FormData ? init.body : null;
  const body = typeof init.body === 'string' ? JSON.parse(init.body) : {};
  const token = localStorage.getItem('nexus_2_token') || '';
  const user = store.getUserById(token.replace(/^demo:/, ''));
  const current = () => user || fail('Выберите демонстрационного сотрудника', 401);
  const role = (orgId: string) => store.getMembership(orgId, current().id)?.role || fail('Нет доступа к организации', 403);
  const manage = (orgId?: string) => {
    const r = orgId ? role(orgId) : current().globalRole;
    if (r !== 'admin' && r !== 'manager') fail('Требуются права менеджера', 403);
  };
  const conv = (convId: string) => {
    const c = store.getConversationById(convId) || fail('Диалог не найден', 404);
    role(c.organizationId); return c;
  };
  const memberList = (orgId: string) => store.getMembersForOrg(orgId).map(({ user: u, role: r }) => ({ userId: u.id, name: u.name, email: u.email, avatarInitials: u.avatarInitials, role: r }));
  const decorate = (c: Conversation) => {
    const messages = store.getMessagesForConversation(c.id);
    const last = [...messages].reverse().find((m) => m.direction !== 'sys');
    const isPeer = c.channelType === 'direct' || c.channelType === 'group';
    const lastMessageDirection: 'in' | 'out' | null = last
      ? (isPeer ? (last.senderUserId === current().id ? 'out' : 'in') : (last.direction === 'out' ? 'out' : 'in'))
      : null;
    return {
      ...c,
      pinnedMessage: store.getMessageById(c.pinnedMessageId || '') || null,
      pendingTransfer: store.getPendingTransferForConversation(c.id) || null,
      lastMessagePreview: last?.deletedAt ? 'Сообщение удалено' : (last?.text || (last?.stickerUrl ? 'Стикер' : last?.attachment ? 'Вложение' : last?.voice ? 'Голосовое сообщение (демо)' : '')),
      lastMessageDirection,
      lastMessageDeliveryStatus: last?.deliveryStatus ?? null,
      lastMessageDeleted: Boolean(last?.deletedAt),
    };
  };
  const addMessage = (c: Conversation, patch: Partial<Message>) => {
    const message: Message = { id: id('msg'), conversationId: c.id, organizationId: c.organizationId, direction: 'out', text: '', senderUserId: current().id, senderName: current().name, deliveryStatus: 'local_simulated', createdAt: now(), timeLabel: new Date().toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' }), ...patch };
    store.addMessage(message);
    store.updateConversation(c.id, { lastActivityLabel: message.timeLabel });
    emit(c.organizationId, 'message:new', { message, conversation: c });
    return message;
  };
  let result: unknown;
  if (parts[0] === 'health') return { status: 'ok', mode: 'browser_demo', whatsapp };
  if (parts[0] === 'auth') {
    if (parts[1] === 'demo-users') return { users: store.getUsers().map(safeUser) };
    if (parts[1] === 'login') {
      const u = store.getUserById(body.userId || '') || fail('Доступны только демонстрационные сотрудники', 401);
      return { token: `demo:${u.id}`, user: safeUser(u), preferences: store.getUserPreferences(u.id), whatsapp };
    }
    return { user: safeUser(current()), preferences: store.getUserPreferences(current().id), emojiPreferences: store.getEmojiPrefs(current().id), whatsapp };
  }
  current();
  if (parts[0] === 'preferences') {
    const patch = parsePreferencesPatch(body) || fail('Недопустимые настройки пользователя.');
    result = { preferences: store.updateUserPreferences(current().id, patch) };
  }
  else if (parts[0] === 'emojis') result = { emojiPreferences: store.updateEmojiPrefs(current().id, body) };
  else if (parts[0] === 'users' && parts[1] === 'search') {
    const q = url.searchParams.get('q') || '';
    result = {
      users: store.searchUsers(q, current().id, 25).map((u) => ({
        id: u.id,
        name: u.name,
        username: u.username ?? null,
        avatarInitials: u.avatarInitials,
        bio: u.bio ?? '',
        online: true,
        lastSeenAt: u.lastSeenAt ?? null,
      })),
    };
  } else if (parts[0] === 'chats' && parts[1] === 'direct' && method === 'POST') {
    const me = current();
    const target = store.getUserById(body.targetUserId || '') || fail('Пользователь не найден.', 404);
    const directKey = `dm:${[me.id, target.id].sort().join(':')}`;
    const existing = store.getDirectConversationByKey(directKey);
    if (existing) {
      result = { conversation: decorate(existing), created: false };
    } else {
      const orgId = body.organizationId || store.getOrganizationsForUser(me.id, false)[0]?.id || 'org_college';
      const contact = { id: id('contact'), organizationId: orgId, name: target.name, phone: target.username ? `@${target.username}` : target.email, kind: target.username ? `@${target.username}` : 'Личный чат', notes: '', isGroup: false, memberCount: 2, whatsappOptIn: false, createdAt: now(), updatedAt: now() };
      const conversation: Conversation = { ...contact, id: id('conv'), contactId: contact.id, channelType: 'direct', directKey, participantIds: [me.id, target.id], unreadByUser: { [me.id]: 0, [target.id]: 0 }, status: 'open', ownerUserId: me.id, ownerName: me.name, unreadCount: 0, tags: [], reminderDueAt: null, reminderFired: false, pinnedMessageId: null, lastActivityLabel: 'Сейчас' };
      store.createConversation(contact, conversation);
      result = { conversation: decorate(conversation), created: true };
      emit(orgId, 'conversation:updated', { conversation });
    }
  } else if (parts[0] === 'chats' && parts[1] === 'group' && method === 'POST') {
    const me = current();
    if (!body.name?.trim()) fail('Введите название группы.');
    const orgId = body.organizationId || store.getOrganizationsForUser(me.id, false)[0]?.id || 'org_college';
    const participantIds = [...new Set<string>([me.id, ...(Array.isArray(body.memberUserIds) ? body.memberUserIds : [])])];
    const contact = { id: id('contact'), organizationId: orgId, name: body.name.trim(), phone: '', kind: 'Группа', notes: '', isGroup: true, memberCount: participantIds.length, whatsappOptIn: false, createdAt: now(), updatedAt: now() };
    const conversation: Conversation = { ...contact, id: id('conv'), contactId: contact.id, channelType: 'group', directKey: null, participantIds, status: 'open', ownerUserId: me.id, ownerName: me.name, unreadCount: 0, tags: [], reminderDueAt: null, reminderFired: false, pinnedMessageId: null, lastActivityLabel: 'Сейчас' };
    store.createConversation(contact, conversation);
    result = { conversation: decorate(conversation) };
    emit(orgId, 'conversation:updated', { conversation });
  }
  else if (parts[0] === 'organizations' && parts.length === 1) {
    if (method === 'GET') result = { organizations: store.getOrganizationsForUser(current().id, false).map((o) => {
      const conversations = store.getConversationsForOrg(o.id);
      return { ...o, myRole: role(o.id), members: memberList(o.id), conversationCount: conversations.length, unreadCount: conversations.reduce((sum, c) => sum + c.unreadCount, 0), needReplyCount: conversations.filter((c) => c.status === 'open' && (c.unreadCount || c.tags.includes('Ответить') || c.reminderDueAt)).length };
    }) };
    else {
      manage();
      if (!body.name?.trim()) fail('Введите название организации');
      const organization = { id: id('org'), slug: id('demo'), name: body.name, category: body.category || 'other', description: body.description || '', phone: body.phone || '', archived: false, archivedAt: null, createdAt: now(), updatedAt: now() };
      store.createOrganization(organization, [{ id: id('member'), organizationId: organization.id, userId: current().id, role: 'admin', createdAt: now() }], []);
      result = { organization };
      emit(undefined, 'organization:updated', {});
    }
  } else if (parts[0] === 'organizations') {
    const orgId = parts[1]; role(orgId);
    if (parts.length === 2) {
      manage(orgId);
      result = { organization: store.updateOrganization(orgId, method === 'DELETE' ? { archived: true, archivedAt: now() } : body), message: 'Демонстрационная организация обновлена' };
      emit(undefined, 'organization:updated', {});
    } else if (parts[2] === 'conversations') {
      if (method === 'GET') result = { conversations: store.getConversationsForOrg(orgId).map(decorate), labels: store.getLabelsForOrg(orgId), quickReplies: store.getQuickRepliesForOrg(orgId), members: memberList(orgId) };
      else {
        if (!body.name?.trim()) fail('Введите имя');
        const contact = { id: id('contact'), organizationId: orgId, name: body.name, phone: body.phone || '', kind: body.kind || '', notes: '', isGroup: !!body.isGroup, memberCount: body.memberCount || 0, whatsappOptIn: false, createdAt: now(), updatedAt: now() };
        const conversation: Conversation = { ...contact, id: id('conv'), contactId: contact.id, status: 'open', ownerUserId: current().id, ownerName: current().name, unreadCount: 0, tags: [], reminderDueAt: null, reminderFired: false, pinnedMessageId: null, lastActivityLabel: 'Сейчас' };
        store.createConversation(contact, conversation); result = { conversation };
        emit(orgId, 'conversation:updated', { conversation });
      }
    } else if (parts[2] === 'quick-replies') {
      store.replaceQuickRepliesForOrg(orgId, body.phrases.map((text: string) => ({ id: id('qr'), organizationId: orgId, text, createdAt: now() })));
      result = { quickReplies: store.getQuickRepliesForOrg(orgId) };
    } else if (parts[2] === 'media') {
      const file = form?.get('file');
      if (!(file instanceof File)) fail('Выберите файл');
      const f = file as File;
      if (f.size > 25 * 1024 * 1024) fail('Максимум 25 МБ');
      const duration = Number(form?.get('durationSeconds') || 0);
      if (f.type.startsWith('video/') && (!duration || duration > 20)) fail('Видео должно быть не длиннее 20 секунд');
      const attachment = { id: id('media'), organizationId: orgId, uploadedByUserId: current().id, kind: (f.type.startsWith('video/') ? 'video' : f.type.startsWith('image/') ? 'image' : 'document') as 'video' | 'image' | 'document', fileName: f.name, mimeType: f.type, sizeBytes: f.size, durationSeconds: duration, url: await readFile(f), thumbnailUrl: String(form?.get('thumbnailDataUrl') || ''), storageDriver: 'local' as const, storageKey: 'browser-only', createdAt: now() };
      store.addMedia(attachment); result = { attachment };
    } else if (parts[2] === 'broadcasts') {
      if (method === 'GET') result = { broadcasts: store.getBroadcastsForOrg(orgId), whatsapp };
      else {
        if (!body.confirmed || !body.policyAccepted || !body.text?.trim()) fail('Подтвердите демонстрационную рассылку');
        const targets = (body.recipientConversationIds as string[]).map(conv);
        if (!targets.length || targets.some((c) => c.organizationId !== orgId)) fail('Некорректные получатели');
        const broadcast = { id: id('broadcast'), organizationId: orgId, createdByUserId: current().id, createdByName: current().name, text: body.text, attachment: store.getMediaById(body.attachmentId || '') || null, mode: 'dev_simulated' as const, recipientCount: targets.length, createdAt: now(), recipients: targets.map((c) => ({ id: id('recipient'), broadcastId: '', conversationId: c.id, contactName: c.name, phone: '', status: 'local_simulated' as const, updatedAt: now() })) };
        targets.forEach((c) => addMessage(c, { text: body.text, attachment: broadcast.attachment }));
        store.addBroadcast(broadcast); result = { broadcast };
      }
    }
  } else if (parts[0] === 'conversations') {
    const c = conv(parts[1]);
    const action = parts[2];
    if (!action) result = { conversation: store.updateConversation(c.id, body) };
    else if (action === 'messages' && parts[4] === 'reaction' && method === 'PUT') {
      const message = store.getMessageById(parts[3]);
      if (!message || message.conversationId !== c.id || message.organizationId !== c.organizationId || message.direction === 'sys') {
        return fail('Сообщение недоступно для реакций.', 404);
      }
      const emoji: unknown = body?.emoji;
      if (emoji !== null && !isReactionEmoji(emoji)) return fail('Выберите один эмодзи.');
      const userId = current().id;
      const change = { conversationId: c.id, messageId: message.id, userId, emoji };
      store.setMessageReaction(message.id, userId, emoji);
      await saving;
      emit(c.organizationId, 'message:reaction', change);
      return change;
    } else if (action === 'messages' && method === 'GET') {
      if (url.searchParams.get('markRead') !== '0') store.updateConversation(c.id, { unreadCount: 0 });
      result = { conversation: decorate(c), messages: store.getMessagesWithReactions(c.id), pendingTransfer: store.getPendingTransferForConversation(c.id) || null, transferAudit: store.getTransferAuditForConversation(c.id) };
    } else if (action === 'messages' || action === 'incoming') {
      if (action === 'messages' && c.status === 'done') fail('Сначала откройте завершённый диалог', 409);
      const sticker = store.getStickersForUser(current().id).find((s) => s.id === body.stickerId);
      if (!body.text?.trim() && !body.attachmentId && !sticker) fail('Введите сообщение');
      const attachment = body.attachmentId ? store.getMediaById(body.attachmentId) : null;
      if (attachment && attachment.organizationId !== c.organizationId) fail('Нет доступа к вложению', 403);
      const reopened = action === 'incoming' && c.status === 'done';
      if (action === 'incoming') store.updateConversation(c.id, { status: 'open', unreadCount: c.unreadCount + 1 });
      result = { message: addMessage(c, { text: body.text || '', attachment, stickerId: sticker?.id, stickerUrl: sticker?.url, stickerAnimated: sticker?.isAnimated, stickerMimeType: sticker?.mimeType, direction: action === 'incoming' ? 'in' : 'out' }), conversation: c, reopened };
    } else if (action === 'complete' || action === 'reopen') {
      store.updateConversation(c.id, { status: action === 'complete' ? 'done' : 'open' });
      result = { conversation: c, message: action === 'complete' ? addMessage(c, { direction: 'sys', systemType: 'status', text: 'Диалог завершён' }) : undefined };
    } else if (action === 'pin') {
      if (body.messageId && store.getMessageById(body.messageId)?.conversationId !== c.id) fail('Сообщение недоступно', 403);
      store.setPinnedMessage(c.id, body.messageId); result = { conversation: c, pinnedMessageId: body.messageId };
    } else if (action === 'transfer') {
      const r = transfers.requestTransfer({ conversationId: c.id, fromUser: current(), toUserId: body.toUserId });
      if (r.error) fail(r.error, r.status); result = r;
    } else if (action === 'transfer-audit') result = { audit: store.getTransferAuditForConversation(c.id) };
    else if (action === 'forward') {
      const message = store.getMessageById(body.messageId);
      if (!message || message.conversationId !== c.id) fail('Сообщение не найдено', 404);
      (body.targetConversationIds as string[]).forEach((target) => { const dest = conv(target); if (dest.status !== 'open') fail('Откройте целевой диалог'); addMessage(dest, { text: message!.text, attachment: message!.attachment, stickerId: message!.stickerId, stickerUrl: message!.stickerUrl, stickerMimeType: message!.stickerMimeType, forwarded: true }); });
      result = { forwardedCount: body.targetConversationIds.length };
    }
    if (method !== 'GET') emit(c.organizationId, 'conversation:updated', { conversation: c });
  } else if (parts[0] === 'transfers') {
    const transfer = store.getTransferById(parts[1]) || fail('Передача не найдена', 404); role(transfer.organizationId);
    const r = parts[2] === 'accept' ? transfers.acceptTransfer(transfer.id, current()) : transfers.rejectTransfer(transfer.id, current());
    if (r.error) fail(r.error, r.status);
    result = { ...r, conversation: store.getConversationById(transfer.conversationId) };
  } else if (parts[0] === 'stickers') {
    const packs = () => store.getStickerPacksForUser(current().id);
    const userState = () => store.getUserStickerState(current().id);
    const newPack = (name: string, source: 'custom' | 'whatsapp_import' = 'custom') => {
      const pack = { id: id('pack'), userId: current().id, organizationId: null, name: name || 'Мои стикеры', author: 'Демо', source, createdAt: now(), updatedAt: now() };
      store.addStickerPack(pack); return pack;
    };
    const uploadSticker = async (file: File, packId: string, name: string) => {
      if (file.size > 550 * 1024) fail('Стикер не должен превышать 550 КБ');
      if (!['image/webp', 'image/png', 'image/gif', 'image/jpeg', 'video/webm'].includes(file.type)) fail('Неподдерживаемый формат стикера');
      const sticker: Sticker = { id: id('stk'), userId: current().id, organizationId: null, packId, name, mimeType: file.type, isAnimated: form?.get('isAnimated') === 'true', width: 512, height: 512, sizeBytes: file.size, storageKey: 'browser-only', url: await readFile(file), emojis: ['✨'], createdAt: now() };
      store.addSticker(sticker); return sticker;
    };
    if (parts[1] === 'packs') {
      if (!parts[2]) result = { pack: newPack(body.name) };
      else {
        const pack = store.getStickerPackById(parts[2]);
        if (!pack || pack.source === 'builtin' || pack.userId !== current().id) fail('Нет доступа к набору', 403);
        if (method === 'DELETE') { store.deleteStickerPack(pack!.id); result = { deleted: true }; }
        else result = { pack: store.updateStickerPack(pack!.id, { name: body.name }) };
      }
    } else if (parts[1] === 'import-whatsapp') {
      const files = form?.getAll('files') as File[] || [];
      if (!files.length) fail('Выберите WebP-файлы');
      if (files.length > 30) fail('Не более 30 файлов');
      const webps: File[] = [];
      const skipped: string[] = [];
      for (const file of files) {
        if (file.name.toLowerCase().endsWith('.webp')) webps.push(new File([file], file.name, { type: 'image/webp' }));
        else if (/\.(zip|wastickers)$/i.test(file.name)) {
          if (file.size > 5 * 1024 * 1024) fail('Архив не должен превышать 5 МБ');
          let count = 0;
          const entries = unzipSync(new Uint8Array(await file.arrayBuffer()), { filter: (entry) => {
            if (++count > 40) fail('Не более 40 файлов в архиве');
            return !entry.name.includes('..') && !entry.name.startsWith('/') && /\.webp$/i.test(entry.name) && entry.originalSize <= 550 * 1024;
          } });
          for (const [name, bytes] of Object.entries(entries)) webps.push(new File([new Uint8Array(bytes)], name.split('/').pop()!, { type: 'image/webp' }));
        } else skipped.push(file.name);
      }
      if (!webps.length || webps.length > 40) fail('Выберите до 40 WebP-стикеров');
      for (const file of webps) {
        const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
        const signature = String.fromCharCode(...header);
        if (signature.slice(0, 4) !== 'RIFF' || signature.slice(8, 12) !== 'WEBP') fail('Некорректный WebP-файл');
      }
      const pack = newPack(String(form?.get('packName') || 'Импорт WhatsApp'), 'whatsapp_import');
      const imported = []; for (const f of webps) imported.push(await uploadSticker(f, pack.id, f.name));
      result = { pack, imported, skipped };
    } else if (parts[1]) {
      const sticker = store.getStickersForUser(current().id).find((s) => s.id === parts[1]) || fail('Стикер не найден', 404);
      if (parts[2] === 'favorite') {
        const st = userState(); const isFavorite = !st.favoriteIds.includes(sticker.id);
        result = { userState: store.updateUserStickerState(current().id, { favoriteIds: isFavorite ? [...st.favoriteIds, sticker.id] : st.favoriteIds.filter((v) => v !== sticker.id) }), isFavorite };
      } else {
        if (sticker.userId !== current().id || store.getStickerPackById(sticker.packId)?.source === 'builtin') fail('Нельзя удалить встроенный стикер', 403);
        store.deleteSticker(sticker.id); result = { deleted: true };
      }
    } else if (method === 'GET') result = { packs: packs(), stickers: store.getStickersForUser(current().id), userState: userState(), whatsappImportNote: 'Демо: файлы хранятся только в этом браузере. Импорт WhatsApp по WebP.' };
    else {
      const file = form?.get('file'); if (!(file instanceof File)) fail('Выберите файл');
      if (Number(form?.get('durationSeconds')) > 3.5) fail('Максимум 3,5 секунды');
      const packId = String(form?.get('packId') || '') || newPack('Мои стикеры').id;
      const pack = store.getStickerPackById(packId);
      if (!pack || pack.source === 'builtin' || pack.userId !== current().id) fail('Выберите свой набор', 403);
      const sticker = await uploadSticker(file as File, packId, String(form?.get('name') || 'Стикер'));
      if (form?.get('addToFavorites') === 'true') store.updateUserStickerState(current().id, { favoriteIds: [...userState().favoriteIds, sticker.id] });
      result = { sticker, packs: packs() };
    }
  } else if (parts[0] === 'support') {
    if (parts[1] === 'status' && method === 'GET') {
      result = { aiMode: 'faq_fallback', model: 'demo-faq-v1', telegramConfigured: false, operatorCount: 0 };
    } else if (parts[1] === 'history' && method === 'GET') {
      result = { messages: [] };
    } else if (parts[1] === 'feedback' && method === 'POST') {
      result = {
        ticketId: String(body.ticketId || 'SUP-DEMO00'),
        helpful: Boolean(body.helpful),
        escalatedToTelegram: !body.helpful,
        telegramSent: false,
        message: body.helpful ? 'Спасибо за оценку!' : 'В боевом режиме обращение уходит операторам в Telegram',
      };
    } else if (parts[1] === 'ask' && method === 'POST') {
      const q = String(body.question || '').trim();
      if (q.length < 2) fail('Введите вопрос (минимум 2 символа).', 400);
      const sessionId = String(body.sessionId || `sess_${crypto.randomUUID().slice(0, 8)}`);
      const ticketId = `SUP-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
      const createdAt = now();
      if (body.escalate) {
        result = {
          sessionId,
          ticketId,
          answer: `Демо-режим: обращение ${ticketId} помечено для отправки оператору в Telegram`,
          handledBy: 'operator_escalation',
          category: 'manual_escalation',
          confidence: 1,
          escalatedToTelegram: true,
          telegramSent: false,
          telegramConfigured: false,
          escalationReason: 'Пользователь запросил живого оператора',
          createdAt,
        };
      } else {
        const faq = matchFaqLocally(q);
        if (faq.matched && faq.article) {
          result = {
            sessionId,
            ticketId,
            answer: faq.article.answer,
            handledBy: 'faq_fallback',
            category: faq.article.category,
            confidence: faq.confidence,
            escalatedToTelegram: false,
            telegramSent: false,
            telegramConfigured: false,
            createdAt,
          };
        } else {
          result = {
            sessionId,
            ticketId,
            answer: `Вопрос требует специалиста (${ticketId}), в боевом режиме ИИ отправит его операторам в Telegram`,
            handledBy: 'faq_fallback',
            category: 'other',
            confidence: faq.confidence,
            escalatedToTelegram: true,
            telegramSent: false,
            telegramConfigured: false,
            escalationReason: 'Сложный вопрос вне базового FAQ',
            createdAt,
          };
        }
      }
    }
  }
  if (result === undefined) fail('Эта операция недоступна в публичном демо', 404);
  await saving;
  return structuredClone(result);
}
