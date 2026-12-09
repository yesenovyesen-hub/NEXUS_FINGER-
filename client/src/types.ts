import type { MessageReaction } from '../../server/src/interactionPreferences';

export type Role = 'admin' | 'manager' | 'employee';
export type OrgCategory = 'edu' | 'sales' | 'support' | 'other';
export type ThemePreference = 'light' | 'dark' | 'system';
export type ThemeAccent = 'default' | 'rose-pine' | 'sunset-horizon' | 'clean-slate';

export interface User {
  id: string;
  email: string;
  username?: string | null;
  name: string;
  bio?: string;
  avatarUrl?: string | null;
  globalRole: Role;
  avatarInitials: string;
  organizationIds?: string[];
  online?: boolean;
  lastSeenAt?: string | null;
}

export interface PublicUserProfile {
  id: string;
  name: string;
  username: string | null;
  avatarInitials: string;
  avatarUrl?: string | null;
  bio: string;
  online: boolean;
  lastSeenAt: string | null;
}

export interface ChatParticipant {
  id: string;
  name: string;
  username: string | null;
  avatarInitials: string;
  avatarUrl?: string | null;
  online: boolean;
  isOwner: boolean;
  isAdmin?: boolean;
}

export interface OrgMember {
  userId: string;
  name: string;
  email: string;
  avatarInitials: string;
  role: Role;
}

export interface Organization {
  id: string;
  slug: string;
  name: string;
  category: OrgCategory;
  description: string;
  phone: string;
  archived: boolean;
  myRole: Role;
  unreadCount: number;
  needReplyCount: number;
  conversationCount: number;
  members: OrgMember[];
}

export interface MediaAttachment {
  id: string;
  organizationId: string;
  kind: 'image' | 'video' | 'document' | 'voice' | 'sticker';
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  durationSeconds?: number | null;
  url: string;
  thumbnailUrl?: string | null;
  createdAt: string;
}

export interface MessageReplyPreview {
  id: string;
  senderName: string;
  text: string;
}

export interface Message {
  reactions?: MessageReaction[];
  id: string;
  conversationId: string;
  organizationId: string;
  direction: 'in' | 'out' | 'sys';
  systemType?: 'status' | 'transfer' | 'info';
  senderUserId?: string | null;
  senderName?: string | null;
  text: string;
  replyTo?: MessageReplyPreview | null;
  editedAt?: string | null;
  deletedAt?: string | null;
  attachment?: MediaAttachment | null;
  stickerId?: string | null;
  stickerUrl?: string | null;
  stickerAnimated?: boolean;
  stickerMimeType?: string | null;
  voice?: { durationSeconds: number; url?: string | null } | null;
  videoNote?: { durationSeconds: number; url: string; mimeType?: string } | null;
  senderAvatarUrl?: string | null;
  senderInitials?: string | null;
  forwarded?: boolean;
  pinned?: boolean;
  deliveryStatus?: 'local_simulated' | 'queued' | 'sent' | 'delivered' | 'read' | 'failed';
  createdAt: string;
  timeLabel: string;
}

export interface ReactionChange {
  conversationId: string;
  messageId: string;
  userId: string;
  emoji: string | null;
}

export interface TransferRequest {
  id: string;
  conversationId: string;
  organizationId: string;
  fromUserId: string;
  fromUserName: string;
  toUserId: string;
  toUserName: string;
  status: 'pending' | 'accepted' | 'rejected' | 'expired';
  createdAt: string;
  expiresAt: number;
  resolvedAt?: string | null;
}

export interface TransferAuditRecord {
  id: string;
  transferRequestId: string;
  conversationId: string;
  fromUserName: string;
  toUserName: string;
  outcome: 'requested' | 'accepted' | 'rejected' | 'expired';
  timestamp: string;
  details: string;
}

export interface Conversation {
  id: string;
  organizationId: string;
  contactId: string;
  name: string;
  phone: string;
  kind: string;
  channelType?: 'workspace' | 'direct' | 'group';
  participantIds?: string[];
  adminUserIds?: string[];
  avatarUrl?: string | null;
  description?: string;
  inviteCode?: string | null;
  onlineCount?: number;
  peerUserId?: string;
  peerUsername?: string | null;
  peerAvatarUrl?: string | null;
  peerOnline?: boolean;
  peerLastSeenAt?: string | null;
  isGroup: boolean;
  memberCount: number;
  status: 'open' | 'done';
  ownerUserId: string;
  ownerName: string;
  unreadCount: number;
  tags: string[];
  reminderDueAt: number | null;
  reminderFired: boolean;
  pinnedMessageId: string | null;
  pinnedMessage?: Message | null;
  pendingTransfer?: TransferRequest | null;
  lastMessagePreview?: string;
  lastMessageDirection?: 'in' | 'out' | null;
  lastMessageDeliveryStatus?: Message['deliveryStatus'] | null;
  lastMessageDeleted?: boolean;
  lastActivityLabel: string;
  updatedAt: string;
}

export interface CustomLabel {
  id: string;
  organizationId: string;
  name: string;
  color: 'neutral' | 'amber' | 'red' | 'emerald';
}

export interface QuickReply {
  id: string;
  organizationId: string;
  text: string;
}

export interface EmojiPreferences {
  userId: string;
  recent: string[];
  frequent: Record<string, number>;
  favorites: string[];
  skinTone: string;
}

export interface StickerPack {
  id: string;
  userId: string;
  name: string;
  author: string;
  source: 'custom' | 'whatsapp_import' | 'builtin';
}

export interface Sticker {
  id: string;
  userId: string;
  packId: string;
  name: string;
  mimeType: string;
  isAnimated: boolean;
  durationSeconds?: number | null;
  width: number;
  height: number;
  sizeBytes: number;
  url: string;
  emojis: string[];
}

export interface UserStickerState {
  userId: string;
  favoriteIds: string[];
  recentIds: string[];
}

export interface BroadcastRecipient {
  id: string;
  conversationId: string;
  contactName: string;
  phone: string;
  status: 'local_simulated' | 'queued' | 'sent' | 'delivered' | 'failed';
  errorMessage?: string | null;
}

export interface Broadcast {
  id: string;
  organizationId: string;
  createdByName: string;
  text: string;
  templateName?: string | null;
  attachment?: MediaAttachment | null;
  mode: 'live' | 'dev_simulated';
  recipientCount: number;
  recipients: BroadcastRecipient[];
  createdAt: string;
}

export interface WhatsAppStatus {
  mode: 'live' | 'dev_simulated';
  configured: boolean;
  apiVersion: string;
  missingRequirements: string[];
}

export interface SupportStatus {
  aiMode: 'gemini' | 'faq_fallback';
  model: string;
  telegramConfigured: boolean;
  operatorCount?: number;
}

export interface SupportHistoryItem {
  role: 'user' | 'assistant' | 'operator';
  text: string;
}

export interface SupportStoredMessage {
  id: string;
  sessionId: string;
  ticketId: string;
  role: 'user' | 'assistant' | 'operator';
  senderName?: string | null;
  text: string;
  handledBy?: 'gemini' | 'faq_fallback' | 'operator_escalation' | 'operator_reply' | null;
  escalatedToTelegram?: boolean;
  telegramSent?: boolean;
  helpful?: boolean | null;
  createdAt: string;
}

export interface SupportAskResult {
  sessionId: string;
  ticketId: string;
  answer: string;
  handledBy: 'gemini' | 'faq_fallback' | 'operator_escalation';
  category: string;
  confidence: number;
  escalatedToTelegram: boolean;
  telegramSent: boolean;
  telegramConfigured: boolean;
  escalationReason?: string;
  createdAt: string;
}

export interface SupportFeedbackResult {
  ticketId: string;
  helpful: boolean;
  escalatedToTelegram: boolean;
  telegramSent: boolean;
  message?: string;
}

export type TelegramDialogType = 'user' | 'group' | 'channel' | 'bot';

export interface TelegramAccountMeta {
  id: string;
  name: string;
  username?: string | null;
  phone?: string | null;
}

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
