import type {
  Broadcast,
  Conversation,
  CustomLabel,
  EmojiPreferences,
  MediaAttachment,
  Message,
  OrgCategory,
  OrgMember,
  Organization,
  QuickReply,
  ReactionChange,
  Sticker,
  StickerPack,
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

  login: (body: { email?: string; password?: string; userId?: string }) =>
    apiRequest<{
      token: string;
      user: User;
      preferences: Preferences;
      whatsapp: WhatsAppStatus;
    }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(body),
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

  sendMessage: (convId: string, payload: { text?: string; attachmentId?: string | null; stickerId?: string | null }) =>
    apiRequest<{ message: Message; conversation: Conversation }>(`/api/conversations/${convId}/messages`, {
      method: 'POST',
      body: JSON.stringify(payload),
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
    payload: Partial<{ name: string; phone: string; kind: string; tags: string[]; reminderDueAt: number | null }>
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
  uploadMedia: (orgId: string, file: File, extra?: { durationSeconds?: number; thumbnailDataUrl?: string }) => {
    const fd = new FormData();
    fd.append('file', file);
    if (extra?.durationSeconds !== undefined) fd.append('durationSeconds', String(extra.durationSeconds));
    if (extra?.thumbnailDataUrl) fd.append('thumbnailDataUrl', extra.thumbnailDataUrl);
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
};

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

  const explicitWs = import.meta.env.VITE_WS_URL;
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const baseWs = explicitWs || `${proto}//${window.location.host}/ws`;

  const open = () => {
    if (closed) return;
    try {
      ws = new WebSocket(`${baseWs}?token=${encodeURIComponent(token)}`);
      ws.onmessage = (ev) => {
        try {
          const parsed = JSON.parse(ev.data);
          onEvent(parsed);
        } catch {
          // ignore malformed messages
        }
      };
      ws.onclose = () => {
        if (!closed) {
          reconnectTimer = window.setTimeout(open, 2500);
        }
      };
    } catch {
      if (!closed) {
        reconnectTimer = window.setTimeout(open, 4000);
      }
    }
  };

  open();

  return () => {
    closed = true;
    if (reconnectTimer) window.clearTimeout(reconnectTimer);
    ws?.close();
  };
}
