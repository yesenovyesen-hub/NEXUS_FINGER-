import type { InterfacePreferences, ReactionPreferences, MessageReaction } from './interactionPreferences.js';

export type Role = 'admin' | 'manager' | 'employee';
export type OrgCategory = 'edu' | 'sales' | 'support' | 'other';
export type ConversationStatus = 'open' | 'done';
export type ThemePreference = 'light' | 'dark' | 'system';
export type TransferStatus = 'pending' | 'accepted' | 'rejected' | 'expired';

export interface User {
  id: string;
  email: string;
  username?: string;
  name: string;
  bio?: string;
  googleSub?: string | null;
  avatarUrl?: string | null;
  passwordHash: string;
  globalRole: Role;
  avatarInitials: string;
  lastSeenAt?: string | null;
  createdAt: string;
}

export interface Organization {
  id: string;
  slug: string;
  name: string;
  category: OrgCategory;
  description: string;
  phone: string;
  archived: boolean;
  archivedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OrganizationMembership {
  id: string;
  organizationId: string;
  userId: string;
  role: Role;
  createdAt: string;
}

export interface Employee {
  id: string;
  userId: string;
  name: string;
  title: string;
  role: Role;
  organizationIds: string[];
  online: boolean;
}

export interface Contact {
  id: string;
  organizationId: string;
  name: string;
  phone: string;
  kind: string;
  notes: string;
  isGroup: boolean;
  memberCount: number;
  whatsappOptIn: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MediaAttachment {
  id: string;
  organizationId: string;
  uploadedByUserId: string;
  kind: 'image' | 'video' | 'document' | 'voice' | 'sticker';
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  durationSeconds?: number | null;
  width?: number | null;
  height?: number | null;
  storageDriver: 'local' | 's3' | 'postgres';
  storageKey: string;
  url: string;
  thumbnailUrl?: string | null;
  isVideoNote?: boolean;
  createdAt: string;
}

export interface MessageReplyPreview {
  id: string;
  senderName: string;
  text: string;
}

export interface Message {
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
  voice?: {
    durationSeconds: number;
    url?: string | null;
  } | null;
  videoNote?: {
    durationSeconds: number;
    url: string;
    mimeType?: string;
  } | null;
  senderAvatarUrl?: string | null;
  senderInitials?: string | null;
  forwarded?: boolean;
  pinned?: boolean;
  deliveryStatus?: 'local_simulated' | 'queued' | 'sent' | 'delivered' | 'read' | 'failed';
  createdAt: string;
  timeLabel: string;
}

export interface PinnedMessage {
  id: string;
  conversationId: string;
  messageId: string;
  pinnedByUserId: string;
  pinnedAt: string;
}

export type ConversationChannelType = 'workspace' | 'direct' | 'group';

export interface Conversation {
  id: string;
  organizationId: string;
  contactId: string;
  name: string;
  phone: string;
  kind: string;
  channelType?: ConversationChannelType;
  directKey?: string | null;
  participantIds?: string[];
  adminUserIds?: string[];
  unreadByUser?: Record<string, number>;
  avatarUrl?: string | null;
  description?: string;
  inviteCode?: string | null;
  isGroup: boolean;
  memberCount: number;
  status: ConversationStatus;
  ownerUserId: string;
  ownerName: string;
  unreadCount: number;
  tags: string[];
  reminderDueAt: number | null;
  reminderFired: boolean;
  pinnedMessageId: string | null;
  lastActivityLabel: string;
  updatedAt: string;
  createdAt: string;
}

export interface TransferRequest {
  id: string;
  conversationId: string;
  organizationId: string;
  fromUserId: string;
  fromUserName: string;
  toUserId: string;
  toUserName: string;
  status: TransferStatus;
  createdAt: string;
  expiresAt: number;
  resolvedAt?: string | null;
  reason?: string;
}

export interface TransferAuditRecord {
  id: string;
  transferRequestId: string;
  conversationId: string;
  organizationId: string;
  fromUserId: string;
  fromUserName: string;
  toUserId: string;
  toUserName: string;
  outcome: 'requested' | 'accepted' | 'rejected' | 'expired';
  actorUserId?: string | null;
  timestamp: string;
  details: string;
}

export interface QuickReply {
  id: string;
  organizationId: string;
  text: string;
  createdAt: string;
}

export interface CustomLabel {
  id: string;
  organizationId: string;
  name: string;
  color: 'neutral' | 'amber' | 'red' | 'emerald';
  createdAt: string;
}

export interface EmojiPreferences {
  userId: string;
  recent: string[];
  frequent: Record<string, number>;
  favorites: string[];
  skinTone: string;
  updatedAt: string;
}

export interface StickerPack {
  id: string;
  userId: string;
  organizationId: string | null;
  name: string;
  author: string;
  source: 'custom' | 'whatsapp_import' | 'builtin';
  createdAt: string;
  updatedAt: string;
}

export interface Sticker {
  id: string;
  userId: string;
  organizationId: string | null;
  packId: string;
  name: string;
  mimeType: string;
  isAnimated: boolean;
  durationSeconds?: number | null;
  width: number;
  height: number;
  sizeBytes: number;
  storageKey: string;
  url: string;
  emojis: string[];
  createdAt: string;
}

export interface UserStickerState {
  userId: string;
  favoriteIds: string[];
  recentIds: string[];
  updatedAt: string;
}

export interface BroadcastRecipient {
  id: string;
  broadcastId: string;
  conversationId: string;
  contactName: string;
  phone: string;
  status: 'local_simulated' | 'queued' | 'sent' | 'delivered' | 'failed';
  errorMessage?: string | null;
  updatedAt: string;
}

export interface Broadcast {
  id: string;
  organizationId: string;
  createdByUserId: string;
  createdByName: string;
  text: string;
  templateName?: string | null;
  attachment?: MediaAttachment | null;
  mode: 'live' | 'dev_simulated';
  recipientCount: number;
  recipients: BroadcastRecipient[];
  createdAt: string;
}

export interface UserPreferences {
  userId: string;
  theme: ThemePreference;
  interface?: InterfacePreferences;
  reactions?: ReactionPreferences;
  updatedAt: string;
}

export interface PushSubscriptionRecord {
  id: string;
  userId: string;
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  userAgent?: string;
  createdAt: string;
  updatedAt: string;
}

export interface VapidKeyPair {
  publicKey: string;
  privateKey: string;
  subject: string;
}

export interface DatabaseState {
  users: User[];
  organizations: Organization[];
  memberships: OrganizationMembership[];
  contacts: Contact[];
  conversations: Conversation[];
  messages: Message[];
  messageReactions?: Array<MessageReaction & { messageId: string }>;
  media: MediaAttachment[];
  transferRequests: TransferRequest[];
  transferAuditHistory: TransferAuditRecord[];
  customLabels: CustomLabel[];
  quickReplies: QuickReply[];
  emojiPreferences: EmojiPreferences[];
  stickerPacks: StickerPack[];
  stickers: Sticker[];
  userStickerStates: UserStickerState[];
  broadcasts: Broadcast[];
  userPreferences: UserPreferences[];
  pushSubscriptions?: PushSubscriptionRecord[];
  vapidKeys?: VapidKeyPair | null;
  processedWebhookIds: string[];
}
