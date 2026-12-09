import type {
  Broadcast,
  ChatParticipant,
  Conversation,
  CustomLabel,
  EmojiPreferences,
  MediaAttachment,
  Message,
  OrgCategory,
  OrgMember,
  Organization,
  PublicUserProfile,
  QuickReply,
  ReactionChange,
  Sticker,
  StickerPack,
  SupportAskResult,
  SupportFeedbackResult,
  SupportHistoryItem,
  SupportStatus,
  SupportStoredMessage,
  TelegramBridgeStatus,
  TelegramChatMessage,
  TelegramDialogSummary,
  ThemePreference,
  TransferAuditRecord,
  TransferRequest,
  User,
  UserStickerState,
  WhatsAppStatus,
} from '../types';
import type { InterfacePreferences, PreferencesPatch, ReactionPreferences } from '../../../server/src/interactionPreferences';

type Preferences = { theme: ThemePreference; interface?: InterfacePreferences; reactions?: ReactionPreferences };

const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const TOKEN_KEY = 'nexus_2_token';

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

export function resolveAssetUrl(url: string | null | undefined): string {
  if (!url) return '';
  if (url.startsWith('data:') || url.startsWith('blob:') || url.startsWith('http://') || url.startsWith('https://')) {
    return url;
  }
  const token = getStoredToken();
  const full = `${API_BASE}${url}`;
  if (!token) return full;
  const sep = full.includes('?') ? '&' : '?';
  return `${full}${sep}token=${encodeURIComponent(token)}`;
}

export function resolveDownloadUrl(url: string): string {
  const resolved = resolveAssetUrl(url);
  if (resolved.startsWith('data:') || resolved.startsWith('blob:')) return resolved;
  return `${resolved}${resolved.includes('?') ? '&' : '?'}download=1`;
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (import.meta.env.VITE_PUBLIC_DEMO === 'true') {
    const { demoRequest } = await import('../demo/runtime');
    return demoRequest(path, init) as Promise<T>;
  }
  const token = getStoredToken();
  const headers = new Headers(init.headers || {});
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (!(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const resp = await fetch(`${API_BASE}${path}`, { ...init, headers });
  const contentType = resp.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await resp.json() : null;
  if (!resp.ok) {
    const errMsg = (data && typeof data.error === 'string' && data.error) || `Ошибка запроса (${resp.status})`;
    const err = new Error(errMsg) as Error & { status?: number; code?: string };
    err.status = resp.status;
    err.code = data?.code;
    throw err;
  }
  return data as T;
}

export const api = {
  getHealth: () => apiRequest<{ status: string; whatsapp: WhatsAppStatus }>('/api/health'),

  getDemoUsers: () => apiRequest<{ users: User[] }>('/api/auth/demo-users'),

  getAuthProviders: () =>
    apiRequest<{ google: { enabled: boolean; clientId: string | null } }>('/api/auth/providers'),

  loginWithGoogle: (credential: string) =>
    apiRequest<{
      token: string;
      user: User;
      preferences: Preferences;
      whatsapp: WhatsAppStatus;
      isNewUser: boolean;
    }>('/api/auth/google', {
      method: 'POST',
      body: JSON.stringify({ credential }),
    }),

  updateProfile: (body: { name?: string; username?: string }) =>
    apiRequest<{ user: User }>('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  uploadAvatar: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return apiRequest<{ user: User }>('/api/auth/avatar', {
      method: 'POST',
      body: fd,
    });
  },

  getChatParticipants: (conversationId: string) =>
    apiRequest<{ participants: ChatParticipant[]; canManage: boolean; isOwner: boolean; inviteCode: string | null }>(
      `/api/chats/${conversationId}/participants`
    ),

  uploadGroupAvatar: (conversationId: string, file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return apiRequest<{ conversation: Conversation }>(`/api/chats/${conversationId}/avatar`, {
      method: 'POST',
      body: fd,
    });
  },

  addChatParticipants: (conversationId: string, userIds: string[]) =>
    apiRequest<{ conversation: Conversation; addedCount: number }>(`/api/chats/${conversationId}/participants`, {
      method: 'POST',
      body: JSON.stringify({ userIds }),
    }),

  removeGroupParticipant: (conversationId: string, userId: string) =>
    apiRequest<{ conversation: Conversation; removedUserId: string }>(
      `/api/chats/${conversationId}/participants/${encodeURIComponent(userId)}`,
      { method: 'DELETE' }
    ),

  setGroupParticipantRole: (conversationId: string, userId: string, isAdmin: boolean) =>
    apiRequest<{ conversation: Conversation; isAdmin: boolean }>(
      `/api/chats/${conversationId}/participants/${encodeURIComponent(userId)}/role`,
      { method: 'PATCH', body: JSON.stringify({ isAdmin }) }
    ),

  getGroupInviteLink: (conversationId: string, rotate = false) =>
    apiRequest<{ inviteCode: string }>(`/api/chats/${conversationId}/invite-link`, {
      method: 'POST',
      body: JSON.stringify({ rotate }),
    }),

  joinGroupByInvite: (inviteCode: string) =>
    apiRequest<{ conversation: Conversation; joined: boolean }>(`/api/chats/join/${encodeURIComponent(inviteCode)}`, {
      method: 'POST',
    }),

  leaveGroupChat: (conversationId: string) =>
    apiRequest<{ left: boolean }>(`/api/chats/${conversationId}/leave`, {
      method: 'POST',
    }),

  register: (body: { name: string; username: string; email: string; password: string }) =>
    apiRequest<{
      token: string;
      user: User;
      preferences: Preferences;
      whatsapp: WhatsAppStatus;
    }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  login: (body: { identifier?: string; email?: string; password?: string; userId?: string }) =>
    apiRequest<{
      token: string;
      user: User;
      preferences: Preferences;
      whatsapp: WhatsAppStatus;
    }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  searchUsers: (q: string) =>
    apiRequest<{ users: PublicUserProfile[] }>(`/api/users/search?q=${encodeURIComponent(q)}`),

  createDirectChat: (targetUserId: string, organizationId?: string) =>
    apiRequest<{ conversation: Conversation; created: boolean }>('/api/chats/direct', {
      method: 'POST',
      body: JSON.stringify({ targetUserId, ...(organizationId ? { organizationId } : {}) }),
    }),

  createGroupChat: (name: string, memberUserIds: string[], organizationId?: string, description?: string) =>
    apiRequest<{ conversation: Conversation }>('/api/chats/group', {
      method: 'POST',
      body: JSON.stringify({
        name,
        memberUserIds,
        ...(organizationId ? { organizationId } : {}),
        ...(description ? { description } : {}),
      }),
    }),

  // Web Push Notifications
  getPushPublicKey: () =>
    apiRequest<{ publicKey: string; enabled: boolean }>('/api/push/public-key'),

  subscribePush: (sub: { endpoint: string; keys: { p256dh: string; auth: string } }) =>
    apiRequest<{ subscribed: boolean; count: number }>('/api/push/subscribe', {
      method: 'POST',
      body: JSON.stringify(sub),
    }),

  unsubscribePush: (endpoint: string) =>
    apiRequest<{ subscribed: boolean }>('/api/push/subscribe', {
      method: 'DELETE',
      body: JSON.stringify({ endpoint }),
    }),

  sendTestPush: () =>
    apiRequest<{ attempted: number; delivered: number }>('/api/push/test', {
      method: 'POST',
    }),

  me: () =>
    apiRequest<{
      user: User;
      preferences: Preferences;
      emojiPreferences: EmojiPreferences;
      whatsapp: WhatsAppStatus;
    }>('/api/auth/me'),

  updatePreferences: (patch: PreferencesPatch) =>
    apiRequest<{ preferences: Preferences }>('/api/preferences', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  setReaction: (conversationId: string, messageId: string, emoji: string | null) =>
    apiRequest<ReactionChange>(`/api/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/reaction`, {
      method: 'PUT',
      body: JSON.stringify({ emoji }),
    }),

  // Organizations
  getOrganizations: () => apiRequest<{ organizations: Organization[] }>('/api/organizations'),

  createOrganization: (payload: { name: string; category: OrgCategory; description: string; phone: string }) =>
    apiRequest<{ organization: Organization }>('/api/organizations', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateOrganization: (
    orgId: string,
    payload: Partial<{ name: string; category: OrgCategory; description: string; phone: string }>
  ) =>
    apiRequest<{ organization: Organization }>(`/api/organizations/${orgId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  archiveOrganization: (orgId: string) =>
    apiRequest<{ organization: Organization; message: string }>(`/api/organizations/${orgId}`, {
      method: 'DELETE',
    }),

  // Conversations & Messages
  getOrgWorkspace: (orgId: string) =>
    apiRequest<{
      conversations: Conversation[];
      labels: CustomLabel[];
      quickReplies: QuickReply[];
      members: OrgMember[];
    }>(`/api/organizations/${orgId}/conversations`),

  createConversation: (
    orgId: string,
    payload: { name: string; phone?: string; kind?: string; isGroup?: boolean; memberCount?: number }
  ) =>
    apiRequest<{ conversation: Conversation }>(`/api/organizations/${orgId}/conversations`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getMessages: (convId: string, markRead = true) =>
    apiRequest<{
      conversation: Conversation;
      messages: Message[];
      pendingTransfer: TransferRequest | null;
      transferAudit: TransferAuditRecord[];
    }>(`/api/conversations/${convId}/messages?markRead=${markRead ? '1' : '0'}`),

  markConversationRead: (convId: string) =>
    apiRequest<{ readChanged: boolean; conversation: Conversation }>(`/api/conversations/${convId}/read`, {
      method: 'POST',
    }),

  sendMessage: (
    convId: string,
    payload: {
      text?: string;
      attachmentId?: string | null;
      stickerId?: string | null;
      replyToMessageId?: string | null;
      isVideoNote?: boolean;
    }
  ) =>
    apiRequest<{ message: Message; conversation: Conversation }>(`/api/conversations/${convId}/messages`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  editMessage: (convId: string, messageId: string, text: string) =>
    apiRequest<{ message: Message }>(`/api/conversations/${convId}/messages/${messageId}`, {
      method: 'PATCH',
      body: JSON.stringify({ text }),
    }),

  deleteMessage: (convId: string, messageId: string) =>
    apiRequest<{ message: Message }>(`/api/conversations/${convId}/messages/${messageId}`, {
      method: 'DELETE',
    }),

  recordIncoming: (convId: string, text: string) =>
    apiRequest<{ message: Message; conversation: Conversation; reopened: boolean }>(`/api/conversations/${convId}/incoming`, {
      method: 'POST',
      body: JSON.stringify({ text }),
    }),

  completeConversation: (convId: string) =>
    apiRequest<{ conversation: Conversation; message: Message }>(`/api/conversations/${convId}/complete`, {
      method: 'POST',
    }),

  reopenConversation: (convId: string) =>
    apiRequest<{ conversation: Conversation }>(`/api/conversations/${convId}/reopen`, {
      method: 'POST',
    }),

  updateConversation: (
    convId: string,
    payload: Partial<{ name: string; description: string; phone: string; kind: string; tags: string[]; reminderDueAt: number | null }>
  ) =>
    apiRequest<{ conversation: Conversation }>(`/api/conversations/${convId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  pinMessage: (convId: string, messageId: string | null) =>
    apiRequest<{ conversation: Conversation; pinnedMessageId: string | null }>(`/api/conversations/${convId}/pin`, {
      method: 'POST',
      body: JSON.stringify({ messageId }),
    }),

  forwardMessage: (convId: string, messageId: string, targetConversationIds: string[]) =>
    apiRequest<{ forwardedCount: number }>(`/api/conversations/${convId}/forward`, {
      method: 'POST',
      body: JSON.stringify({ messageId, targetConversationIds }),
    }),

  // Transfers
  requestTransfer: (convId: string, toUserId: string) =>
    apiRequest<{ transfer: TransferRequest }>(`/api/conversations/${convId}/transfer`, {
      method: 'POST',
      body: JSON.stringify({ toUserId }),
    }),

  acceptTransfer: (transferId: string) =>
    apiRequest<{ transfer: TransferRequest; message: Message; conversation: Conversation }>(
      `/api/transfers/${transferId}/accept`,
      { method: 'POST' }
    ),

  rejectTransfer: (transferId: string) =>
    apiRequest<{ transfer: TransferRequest; conversation: Conversation }>(`/api/transfers/${transferId}/reject`, {
      method: 'POST',
    }),

  getTransferAudit: (convId: string) =>
    apiRequest<{ audit: TransferAuditRecord[] }>(`/api/conversations/${convId}/transfer-audit`),

  // Media
  uploadMedia: (
    orgId: string,
    file: File,
    extra?: { durationSeconds?: number; thumbnailDataUrl?: string; mediaPurpose?: 'video_note' }
  ) => {
    const fd = new FormData();
    fd.append('file', file);
    if (extra?.durationSeconds !== undefined) fd.append('durationSeconds', String(extra.durationSeconds));
    if (extra?.thumbnailDataUrl) fd.append('thumbnailDataUrl', extra.thumbnailDataUrl);
    if (extra?.mediaPurpose) fd.append('mediaPurpose', extra.mediaPurpose);
    return apiRequest<{ attachment: MediaAttachment }>(`/api/organizations/${orgId}/media`, {
      method: 'POST',
      body: fd,
    });
  },

  // Quick Replies & Emoji Preferences
  saveQuickReplies: (orgId: string, phrases: string[]) =>
    apiRequest<{ quickReplies: QuickReply[] }>(`/api/organizations/${orgId}/quick-replies`, {
      method: 'PUT',
      body: JSON.stringify({ phrases }),
    }),

  saveEmojiPreferences: (prefs: Partial<EmojiPreferences>) =>
    apiRequest<{ emojiPreferences: EmojiPreferences }>('/api/emojis/preferences', {
      method: 'PUT',
      body: JSON.stringify(prefs),
    }),

  // Stickers
  getStickers: () =>
    apiRequest<{
      packs: StickerPack[];
      stickers: Sticker[];
      userState: UserStickerState;
      whatsappImportNote: string;
    }>('/api/stickers'),

  createStickerPack: (name: string) =>
    apiRequest<{ pack: StickerPack }>('/api/stickers/packs', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),

  renameStickerPack: (packId: string, name: string) =>
    apiRequest<{ pack: StickerPack }>(`/api/stickers/packs/${packId}`, {
      method: 'PATCH',
      body: JSON.stringify({ name }),
    }),

  deleteStickerPack: (packId: string) =>
    apiRequest<{ deleted: boolean }>(`/api/stickers/packs/${packId}`, {
      method: 'DELETE',
    }),

  uploadSticker: (params: {
    file: Blob;
    fileName: string;
    name: string;
    packId?: string;
    isAnimated?: boolean;
    durationSeconds?: number;
    addToFavorites?: boolean;
    emojis?: string;
  }) => {
    const fd = new FormData();
    fd.append('file', params.file, params.fileName);
    fd.append('name', params.name);
    if (params.packId) fd.append('packId', params.packId);
    if (params.isAnimated) fd.append('isAnimated', 'true');
    if (params.durationSeconds) fd.append('durationSeconds', String(params.durationSeconds));
    if (params.addToFavorites) fd.append('addToFavorites', 'true');
    if (params.emojis) fd.append('emojis', params.emojis);
    return apiRequest<{ sticker: Sticker; packs: StickerPack[] }>('/api/stickers', {
      method: 'POST',
      body: fd,
    });
  },

  importWhatsAppStickers: (files: File[], packName: string) => {
    const fd = new FormData();
    fd.append('packName', packName);
    for (const f of files) fd.append('files', f);
    return apiRequest<{ pack: StickerPack; imported: Sticker[]; skipped: string[] }>('/api/stickers/import-whatsapp', {
      method: 'POST',
      body: fd,
    });
  },

  deleteSticker: (stickerId: string) =>
    apiRequest<{ deleted: boolean }>(`/api/stickers/${stickerId}`, {
      method: 'DELETE',
    }),

  toggleFavoriteSticker: (stickerId: string) =>
    apiRequest<{ userState: UserStickerState; isFavorite: boolean }>(`/api/stickers/${stickerId}/favorite`, {
      method: 'POST',
    }),

  // Broadcasts
  getBroadcasts: (orgId: string) =>
    apiRequest<{ broadcasts: Broadcast[]; whatsapp: WhatsAppStatus }>(`/api/organizations/${orgId}/broadcasts`),

  sendBroadcast: (
    orgId: string,
    payload: {
      text: string;
      recipientConversationIds: string[];
      templateName?: string;
      attachmentId?: string | null;
      confirmed: true;
      policyAccepted: true;
    }
  ) =>
    apiRequest<{ broadcast: Broadcast }>(`/api/organizations/${orgId}/broadcasts`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // AI Technical Support
  getSupportStatus: () => apiRequest<SupportStatus>('/api/support/status'),

  getSupportHistory: (sessionId: string) =>
    apiRequest<{ messages: SupportStoredMessage[] }>(`/api/support/history?sessionId=${encodeURIComponent(sessionId)}`, {
      cache: 'no-store',
    }),

  askSupport: (payload: { sessionId?: string; question: string; history?: SupportHistoryItem[]; escalate?: boolean }) =>
    apiRequest<SupportAskResult>('/api/support/ask', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  sendSupportFeedback: (payload: { ticketId: string; helpful: boolean }) =>
    apiRequest<SupportFeedbackResult>('/api/support/feedback', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  subscribeSupportStream: (sessionId: string, onMessage: (msg: SupportStoredMessage) => void): (() => void) => {
    if (
      import.meta.env.VITE_PUBLIC_DEMO === 'true' ||
      typeof window === 'undefined' ||
      typeof EventSource === 'undefined' ||
      !sessionId
    ) {
      return () => {};
    }
    const url = `${API_BASE}/api/support/stream?sessionId=${encodeURIComponent(sessionId)}`;
    const es = new EventSource(url);
    const handler = (event: Event) => {
      try {
        const msg = JSON.parse((event as MessageEvent).data) as SupportStoredMessage;
        if (msg && msg.id) onMessage(msg);
      } catch {
        // ignore malformed SSE frame
      }
    };
    es.addEventListener('message', handler);
    return () => {
      es.removeEventListener('message', handler);
      es.close();
    };
  },

  // Telegram MTProto User Bridge
  getTelegramStatus: () => apiRequest<TelegramBridgeStatus>('/api/telegram/status', { cache: 'no-store' }),

  sendTelegramCode: (phone: string) =>
    apiRequest<{ sent: true; phone: string; deliveryHint?: string }>('/api/telegram/auth/send-code', {
      method: 'POST',
      body: JSON.stringify({ phone }),
    }),

  startTelegramQr: () =>
    apiRequest<{ qrDataUrl: string; expiresAt: string }>('/api/telegram/auth/qr/start', {
      method: 'POST',
    }),

  pollTelegramQr: (password?: string) =>
    apiRequest<{
      status: 'pending' | 'connected' | 'password_required' | 'expired';
      qrDataUrl?: string;
      expiresAt?: string;
      account?: TelegramBridgeStatus['account'];
    }>('/api/telegram/auth/qr/poll', {
      method: 'POST',
      body: JSON.stringify(password ? { password } : {}),
    }),

  verifyTelegramCode: (code: string, password?: string) =>
    apiRequest<{ connected: boolean; needsPassword?: boolean; account?: TelegramBridgeStatus['account'] }>(
      '/api/telegram/auth/verify',
      {
        method: 'POST',
        body: JSON.stringify({ code, ...(password ? { password } : {}) }),
      }
    ),

  disconnectTelegram: () =>
    apiRequest<{ disconnected: true }>('/api/telegram/disconnect', { method: 'POST' }),

  getTelegramDialogs: (filter: 'all' | 'users' | 'groups' | 'bots' | 'channels' = 'all', limit = 45) =>
    apiRequest<{ dialogs: TelegramDialogSummary[] }>(
      `/api/telegram/dialogs?filter=${encodeURIComponent(filter)}&limit=${limit}`,
      { cache: 'no-store' }
    ),

  getTelegramMessages: (peerId: string, limit = 40) =>
    apiRequest<{ messages: TelegramChatMessage[] }>(
      `/api/telegram/dialogs/${encodeURIComponent(peerId)}/messages?limit=${limit}`,
      { cache: 'no-store' }
    ),

  sendTelegramMessage: (peerId: string, text: string) =>
    apiRequest<{ message: TelegramChatMessage }>(
      `/api/telegram/dialogs/${encodeURIComponent(peerId)}/messages`,
      {
        method: 'POST',
        body: JSON.stringify({ text }),
      }
    ),

  subscribeTelegramStream: (onMessage: (msg: TelegramChatMessage) => void): (() => void) => {
    const token = getStoredToken();
    if (
      import.meta.env.VITE_PUBLIC_DEMO === 'true' ||
      typeof window === 'undefined' ||
      typeof EventSource === 'undefined' ||
      !token
    ) {
      return () => {};
    }
    const url = `${API_BASE}/api/telegram/stream?token=${encodeURIComponent(token)}`;
    const es = new EventSource(url);
    const handler = (event: Event) => {
      try {
        const msg = JSON.parse((event as MessageEvent).data) as TelegramChatMessage;
        if (msg && msg.id) onMessage(msg);
      } catch {
        // ignore malformed frame
      }
    };
    es.addEventListener('message', handler);
    return () => {
      es.removeEventListener('message', handler);
      es.close();
    };
  },
};

let activeRealtimeSocket: WebSocket | null = null;

export function sendRealtimeTyping(conversationId: string) {
  if (!conversationId) return;
  if (activeRealtimeSocket && activeRealtimeSocket.readyState === WebSocket.OPEN) {
    try {
      activeRealtimeSocket.send(JSON.stringify({ type: 'typing', conversationId }));
    } catch {
      // ignore transient socket errors
    }
  }
}

export function connectRealtime(
  token: string,
  onEvent: (event: { type: string; organizationId?: string; payload: unknown }) => void
): () => void {
  if (import.meta.env.VITE_PUBLIC_DEMO === 'true') {
    let cancelled = false;
    let disconnect = () => {};
    void import('../demo/runtime').then(({ subscribeDemo }) => {
      if (!cancelled) disconnect = subscribeDemo(onEvent);
    });
    return () => { cancelled = true; disconnect(); };
  }
  let ws: WebSocket | null = null;
  let closed = false;
  let reconnectTimer: number | null = null;
  let retryAttempt = 0;

  const explicitWs = import.meta.env.VITE_WS_URL;
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const baseWs = explicitWs || `${proto}//${window.location.host}/ws`;

  const scheduleReconnect = () => {
    if (closed || reconnectTimer !== null) return;
    const delay = Math.min(12_000, 1200 * Math.pow(1.6, retryAttempt));
    retryAttempt = Math.min(retryAttempt + 1, 6);
    reconnectTimer = window.setTimeout(() => {
      reconnectTimer = null;
      open();
    }, delay);
  };

  const open = () => {
    if (closed) return;
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
    try {
      ws = new WebSocket(`${baseWs}?token=${encodeURIComponent(token)}`);
      activeRealtimeSocket = ws;
      ws.onopen = () => {
        retryAttempt = 0;
      };
      ws.onmessage = (ev) => {
        try {
          const parsed = JSON.parse(ev.data);
          onEvent(parsed);
        } catch {
          // ignore malformed messages
        }
      };
      ws.onclose = () => {
        if (activeRealtimeSocket === ws) activeRealtimeSocket = null;
        ws = null;
        scheduleReconnect();
      };
      ws.onerror = () => {
        // onclose will trigger reconnect
      };
    } catch {
      scheduleReconnect();
    }
  };

  const handleResume = () => {
    if (closed) return;
    if (document.visibilityState === 'visible' && (!ws || ws.readyState === WebSocket.CLOSED)) {
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      retryAttempt = 0;
      open();
    }
  };

  window.addEventListener('online', handleResume);
  document.addEventListener('visibilitychange', handleResume);

  open();

  return () => {
    closed = true;
    window.removeEventListener('online', handleResume);
    document.removeEventListener('visibilitychange', handleResume);
    if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
    if (activeRealtimeSocket === ws) activeRealtimeSocket = null;
    ws?.close();
  };
}
