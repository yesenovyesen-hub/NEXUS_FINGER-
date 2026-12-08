import type { Broadcast, Contact, Conversation, CustomLabel, DatabaseState, EmojiPreferences, MediaAttachment, Message, Organization, OrganizationMembership, PushSubscriptionRecord, QuickReply, Sticker, StickerPack, TransferAuditRecord, TransferRequest, User, UserPreferences, UserStickerState, VapidKeyPair } from '../types.js';
import { DEFAULT_INTERFACE, DEFAULT_REACTIONS, type PreferencesPatch } from '../interactionPreferences.js';

export class CoreStore {
  constructor(protected state: DatabaseState, private readonly save: (state: DatabaseState) => void = () => {}) {}
  persist() { this.save(this.state); }
  // --- Users & Memberships ---
  getUsers(): User[] {
    return this.state.users;
  }

  getUserById(id: string): User | undefined {
    return this.state.users.find((u) => u.id === id);
  }

  getUserByEmail(email: string): User | undefined {
    const clean = email.trim().toLowerCase();
    return this.state.users.find((u) => u.email.toLowerCase() === clean);
  }

  getUserByUsername(username: string): User | undefined {
    const clean = username.trim().replace(/^@/, '').toLowerCase();
    if (!clean) return undefined;
    return this.state.users.find((u) => u.username?.toLowerCase() === clean);
  }

  getUserByGoogleSub(googleSub: string): User | undefined {
    if (!googleSub) return undefined;
    return this.state.users.find((u) => u.googleSub === googleSub);
  }

  addUser(user: User) {
    this.state.users.push(user);
    this.persist();
  }

  updateUser(userId: string, patch: Partial<User>): User | undefined {
    const user = this.getUserById(userId);
    if (!user) return undefined;
    Object.assign(user, patch);
    this.persist();
    return user;
  }

  searchUsers(query: string, excludeUserId?: string, limit = 20): User[] {
    const q = query.trim().replace(/^@/, '').toLowerCase();
    return this.state.users
      .filter((u) => {
        if (excludeUserId && u.id === excludeUserId) return false;
        if (!q) return true;
        return (
          u.name.toLowerCase().includes(q) ||
          (u.username?.toLowerCase().includes(q) ?? false) ||
          u.email.toLowerCase().includes(q)
        );
      })
      .slice(0, limit);
  }

  getAllOrganizations(includeArchived = false): Organization[] {
    return this.state.organizations.filter((o) => includeArchived || !o.archived);
  }

  getMembership(organizationId: string, userId: string): OrganizationMembership | undefined {
    return this.state.memberships.find((m) => m.organizationId === organizationId && m.userId === userId);
  }

  getMembershipsForUser(userId: string): OrganizationMembership[] {
    return this.state.memberships.filter((m) => m.userId === userId);
  }

  getMembersForOrg(organizationId: string): Array<{ user: User; role: OrganizationMembership['role'] }> {
    return this.state.memberships
      .filter((m) => m.organizationId === organizationId)
      .map((m) => ({ user: this.getUserById(m.userId)!, role: m.role }))
      .filter((x) => Boolean(x.user));
  }

  addMembership(m: OrganizationMembership) {
    this.state.memberships.push(m);
    this.persist();
  }

  // --- Organizations ---
  getOrganizationsForUser(userId: string, includeArchived = false): Organization[] {
    const orgIds = new Set(this.getMembershipsForUser(userId).map((m) => m.organizationId));
    return this.state.organizations.filter((o) => orgIds.has(o.id) && (includeArchived || !o.archived));
  }

  getOrganizationById(id: string): Organization | undefined {
    return this.state.organizations.find((o) => o.id === id);
  }

  createOrganization(org: Organization, memberships: OrganizationMembership[], labels: CustomLabel[]) {
    this.state.organizations.push(org);
    this.state.memberships.push(...memberships);
    this.state.customLabels.push(...labels);
    this.persist();
  }

  updateOrganization(id: string, patch: Partial<Organization>): Organization | undefined {
    const org = this.getOrganizationById(id);
    if (!org) return undefined;
    Object.assign(org, patch, { updatedAt: new Date().toISOString() });
    this.persist();
    return org;
  }

  // --- Contacts & Conversations ---
  getConversationsForOrg(organizationId: string): Conversation[] {
    return this.state.conversations.filter((c) => c.organizationId === organizationId);
  }

  getConversationsVisibleToUser(organizationId: string, userId: string): Conversation[] {
    return this.state.conversations.filter((c) => {
      if (c.organizationId !== organizationId) return false;
      if (c.channelType === 'direct' || c.channelType === 'group') {
        return Array.isArray(c.participantIds) && c.participantIds.includes(userId);
      }
      return true;
    });
  }

  hasConversationAccess(conv: Conversation, userId: string): boolean {
    if (conv.channelType === 'direct' || conv.channelType === 'group') {
      return Array.isArray(conv.participantIds) && conv.participantIds.includes(userId);
    }
    return Boolean(this.getMembership(conv.organizationId, userId));
  }

  getDirectConversationByKey(directKey: string): Conversation | undefined {
    return this.state.conversations.find((c) => c.directKey === directKey);
  }

  getGroupByInviteCode(code: string): Conversation | undefined {
    const clean = code.trim();
    if (!clean) return undefined;
    return this.state.conversations.find((c) => c.channelType === 'group' && c.inviteCode === clean);
  }

  getConversationByInviteCode(code: string): Conversation | undefined {
    const clean = code.trim();
    if (!clean) return undefined;
    return this.state.conversations.find((c) => c.channelType === 'group' && c.inviteCode === clean);
  }

  getPeerUserIdsForUser(userId: string): string[] {
    const peers = new Set<string>();
    for (const c of this.state.conversations) {
      if ((c.channelType === 'direct' || c.channelType === 'group') && Array.isArray(c.participantIds) && c.participantIds.includes(userId)) {
        for (const pid of c.participantIds) {
          if (pid !== userId) peers.add(pid);
        }
      }
    }
    return [...peers];
  }

  markMessagesDeliveredForUser(userId: string): Conversation[] {
    const affected: Conversation[] = [];
    const affectedIds = new Set<string>();
    const eligibleConvIds = new Set<string>();
    const userOrgIds = new Set(this.getMembershipsForUser(userId).map((m) => m.organizationId));
    for (const c of this.state.conversations) {
      const isPeerMember =
        (c.channelType === 'direct' || c.channelType === 'group') &&
        Array.isArray(c.participantIds) &&
        c.participantIds.includes(userId);
      const isOrgGroupMember = c.isGroup && !Array.isArray(c.participantIds) && userOrgIds.has(c.organizationId);
      if (isPeerMember || isOrgGroupMember) {
        eligibleConvIds.add(c.id);
      }
    }
    if (eligibleConvIds.size === 0) return affected;

    let anyChanged = false;
    for (const m of this.state.messages) {
      if (
        eligibleConvIds.has(m.conversationId) &&
        m.direction !== 'sys' &&
        m.senderUserId !== userId &&
        m.deliveryStatus === 'sent'
      ) {
        m.deliveryStatus = 'delivered';
        anyChanged = true;
        if (!affectedIds.has(m.conversationId)) {
          affectedIds.add(m.conversationId);
          const conv = this.getConversationById(m.conversationId);
          if (conv) affected.push(conv);
        }
      }
    }
    if (anyChanged) {
      this.persist();
    }
    return affected;
  }

  markConversationReadForUser(conversationId: string, userId: string): boolean {
    const conv = this.getConversationById(conversationId);
    if (!conv) return false;
    let changed = false;
    if (conv.channelType === 'direct' || conv.channelType === 'group') {
      const map = (conv.unreadByUser ??= {});
      if ((map[userId] || 0) > 0) {
        map[userId] = 0;
        changed = true;
      }
      for (const m of this.state.messages) {
        if (m.conversationId === conversationId && m.direction !== 'sys' && m.senderUserId !== userId && m.deliveryStatus !== 'read') {
          m.deliveryStatus = 'read';
          changed = true;
        }
      }
    } else {
      if (conv.unreadCount > 0) {
        conv.unreadCount = 0;
        changed = true;
      }
      if (conv.isGroup) {
        for (const m of this.state.messages) {
          if (
            m.conversationId === conversationId &&
            m.direction !== 'sys' &&
            m.senderUserId &&
            m.senderUserId !== userId &&
            m.deliveryStatus !== 'read'
          ) {
            m.deliveryStatus = 'read';
            changed = true;
          }
        }
      }
    }
    if (changed) {
      conv.updatedAt = new Date().toISOString();
      this.persist();
    }
    return changed;
  }

  getConversationById(id: string): Conversation | undefined {
    return this.state.conversations.find((c) => c.id === id);
  }

  createConversation(contact: Contact, conversation: Conversation) {
    this.state.contacts.push(contact);
    this.state.conversations.unshift(conversation);
    this.persist();
  }

  updateConversation(id: string, patch: Partial<Conversation>): Conversation | undefined {
    const conv = this.getConversationById(id);
    if (!conv) return undefined;
    Object.assign(conv, patch, { updatedAt: new Date().toISOString() });
    const contact = this.state.contacts.find((c) => c.id === conv.contactId);
    if (contact) {
      if (patch.name !== undefined) contact.name = patch.name;
      if (patch.phone !== undefined) contact.phone = patch.phone;
      if (patch.kind !== undefined) contact.kind = patch.kind;
      contact.updatedAt = new Date().toISOString();
    }
    this.persist();
    return conv;
  }

  // --- Messages ---
  getMessagesForConversation(conversationId: string): Message[] {
    return this.state.messages.filter((m) => m.conversationId === conversationId);
  }

  getMessageById(id: string): Message | undefined {
    return this.state.messages.find((m) => m.id === id);
  }

  getMessagesWithReactions(conversationId: string) {
    const messages = this.getMessagesForConversation(conversationId);
    const byId = new Map(messages.map((message) => [message.id, { ...message, reactions: [] as Array<{ userId: string; emoji: string }> }]));
    for (const { messageId, userId, emoji } of this.state.messageReactions || []) {
      byId.get(messageId)?.reactions.push({ userId, emoji });
    }
    return [...byId.values()];
  }

  setMessageReaction(messageId: string, userId: string, emoji: string | null) {
    const reactions = (this.state.messageReactions ??= []);
    const index = reactions.findIndex((record) => record.messageId === messageId && record.userId === userId);
    if (emoji === null) {
      if (index !== -1) reactions.splice(index, 1);
    } else if (index === -1) {
      reactions.push({ messageId, userId, emoji });
    } else {
      reactions[index].emoji = emoji;
    }
    this.persist();
  }

  addMessage(msg: Message) {
    this.state.messages.push(msg);
    this.persist();
  }

  updateMessage(id: string, patch: Partial<Message>): Message | undefined {
    const msg = this.getMessageById(id);
    if (!msg) return undefined;
    Object.assign(msg, patch);
    this.persist();
    return msg;
  }

  removeTransferNotificationsForConversation(conversationId: string) {
    this.state.messages = this.state.messages.filter(
      (m) => !(m.conversationId === conversationId && m.direction === 'sys' && m.systemType === 'transfer')
    );
    this.persist();
  }

  setPinnedMessage(conversationId: string, messageId: string | null) {
    for (const m of this.state.messages) {
      if (m.conversationId === conversationId) {
        m.pinned = messageId !== null && m.id === messageId;
      }
    }
    const conv = this.getConversationById(conversationId);
    if (conv) {
      conv.pinnedMessageId = messageId;
      conv.updatedAt = new Date().toISOString();
    }
    this.persist();
  }

  // --- Media ---
  addMedia(media: MediaAttachment) {
    this.state.media.push(media);
    this.persist();
  }

  getMediaById(id: string): MediaAttachment | undefined {
    return this.state.media.find((m) => m.id === id);
  }

  // --- Transfers ---
  getPendingTransferForConversation(conversationId: string): TransferRequest | undefined {
    return this.state.transferRequests.find((t) => t.conversationId === conversationId && t.status === 'pending');
  }

  getPendingTransfersForOrg(organizationId: string): TransferRequest[] {
    return this.state.transferRequests.filter((t) => t.organizationId === organizationId && t.status === 'pending');
  }

  getAllPendingTransfers(): TransferRequest[] {
    return this.state.transferRequests.filter((t) => t.status === 'pending');
  }

  getTransferById(id: string): TransferRequest | undefined {
    return this.state.transferRequests.find((t) => t.id === id);
  }

  addTransferRequest(req: TransferRequest) {
    this.state.transferRequests.push(req);
    this.persist();
  }

  updateTransferRequest(id: string, patch: Partial<TransferRequest>): TransferRequest | undefined {
    const t = this.getTransferById(id);
    if (!t) return undefined;
    Object.assign(t, patch);
    this.persist();
    return t;
  }

  addTransferAudit(record: TransferAuditRecord) {
    this.state.transferAuditHistory.unshift(record);
    this.persist();
  }

  getTransferAuditForConversation(conversationId: string): TransferAuditRecord[] {
    return this.state.transferAuditHistory.filter((r) => r.conversationId === conversationId);
  }

  // --- Labels & Quick Replies ---
  getLabelsForOrg(organizationId: string): CustomLabel[] {
    return this.state.customLabels.filter((l) => l.organizationId === organizationId);
  }

  getQuickRepliesForOrg(organizationId: string): QuickReply[] {
    return this.state.quickReplies.filter((q) => q.organizationId === organizationId);
  }

  replaceQuickRepliesForOrg(organizationId: string, replies: QuickReply[]) {
    this.state.quickReplies = this.state.quickReplies
      .filter((q) => q.organizationId !== organizationId)
      .concat(replies);
    this.persist();
  }

  // --- Emoji Preferences ---
  getEmojiPrefs(userId: string): EmojiPreferences {
    let pref = this.state.emojiPreferences.find((p) => p.userId === userId);
    if (!pref) {
      pref = {
        userId,
        recent: ['👍', '✅', '🙏', '😊'],
        frequent: { '👍': 2, '✅': 2 },
        favorites: ['✅', '👍'],
        skinTone: '',
        updatedAt: new Date().toISOString(),
      };
      this.state.emojiPreferences.push(pref);
      this.persist();
    }
    return pref;
  }

  updateEmojiPrefs(userId: string, patch: Partial<EmojiPreferences>): EmojiPreferences {
    const pref = this.getEmojiPrefs(userId);
    Object.assign(pref, patch, { updatedAt: new Date().toISOString() });
    this.persist();
    return pref;
  }

  // --- Stickers & Packs ---
  getStickerPacksForUser(userId: string): StickerPack[] {
    return this.state.stickerPacks.filter((p) => p.source === 'builtin' || p.userId === userId);
  }

  getStickerPackById(id: string): StickerPack | undefined {
    return this.state.stickerPacks.find((p) => p.id === id);
  }

  addStickerPack(pack: StickerPack) {
    this.state.stickerPacks.push(pack);
    this.persist();
  }

  updateStickerPack(id: string, patch: Partial<StickerPack>): StickerPack | undefined {
    const pack = this.getStickerPackById(id);
    if (!pack) return undefined;
    Object.assign(pack, patch, { updatedAt: new Date().toISOString() });
    this.persist();
    return pack;
  }

  deleteStickerPack(id: string) {
    this.state.stickerPacks = this.state.stickerPacks.filter((p) => p.id !== id);
    this.state.stickers = this.state.stickers.filter((s) => s.packId !== id);
    this.persist();
  }

  getStickersForUser(userId: string): Sticker[] {
    const packIds = new Set(this.getStickerPacksForUser(userId).map((p) => p.id));
    return this.state.stickers.filter((s) => packIds.has(s.packId) || s.userId === userId);
  }

  getStickerById(id: string): Sticker | undefined {
    return this.state.stickers.find((s) => s.id === id);
  }

  addSticker(sticker: Sticker) {
    this.state.stickers.unshift(sticker);
    this.persist();
  }

  updateSticker(id: string, patch: Partial<Sticker>): Sticker | undefined {
    const s = this.getStickerById(id);
    if (!s) return undefined;
    Object.assign(s, patch);
    this.persist();
    return s;
  }

  deleteSticker(id: string) {
    this.state.stickers = this.state.stickers.filter((s) => s.id !== id);
    for (const st of this.state.userStickerStates) {
      st.favoriteIds = st.favoriteIds.filter((f) => f !== id);
      st.recentIds = st.recentIds.filter((r) => r !== id);
    }
    this.persist();
  }

  getUserStickerState(userId: string): UserStickerState {
    let st = this.state.userStickerStates.find((s) => s.userId === userId);
    if (!st) {
      st = {
        userId,
        favoriteIds: ['stk_1'],
        recentIds: ['stk_1'],
        updatedAt: new Date().toISOString(),
      };
      this.state.userStickerStates.push(st);
      this.persist();
    }
    return st;
  }

  updateUserStickerState(userId: string, patch: Partial<UserStickerState>): UserStickerState {
    const st = this.getUserStickerState(userId);
    Object.assign(st, patch, { updatedAt: new Date().toISOString() });
    this.persist();
    return st;
  }

  // --- Broadcasts ---
  getBroadcastsForOrg(organizationId: string): Broadcast[] {
    return this.state.broadcasts.filter((b) => b.organizationId === organizationId);
  }

  addBroadcast(bc: Broadcast) {
    this.state.broadcasts.unshift(bc);
    this.persist();
  }

  // --- User Preferences ---
  getUserPreferences(userId: string): UserPreferences {
    let pref = this.state.userPreferences.find((p) => p.userId === userId);
    if (!pref) {
      pref = { userId, theme: 'system', updatedAt: new Date().toISOString() };
      this.state.userPreferences.push(pref);
      this.persist();
    }
    return { ...pref, interface: { ...DEFAULT_INTERFACE, ...pref.interface }, reactions: { ...DEFAULT_REACTIONS, ...pref.reactions } };
  }

  updateUserPreferences(userId: string, patch: PreferencesPatch): UserPreferences {
    const current = this.getUserPreferences(userId);
    const pref = this.state.userPreferences.find((p) => p.userId === userId)!;
    if (patch.theme) pref.theme = patch.theme;
    if (patch.interface) pref.interface = { ...DEFAULT_INTERFACE, ...current.interface, ...patch.interface };
    if (patch.reactions) pref.reactions = { ...DEFAULT_REACTIONS, ...current.reactions, ...patch.reactions };
    pref.updatedAt = new Date().toISOString();
    this.persist();
    return this.getUserPreferences(userId);
  }

  // --- Web Push Subscriptions & VAPID Keys ---
  getVapidKeys(): VapidKeyPair | null {
    return this.state.vapidKeys ?? null;
  }

  setVapidKeys(keys: VapidKeyPair) {
    this.state.vapidKeys = keys;
    this.persist();
  }

  getPushSubscriptionsForUser(userId: string): PushSubscriptionRecord[] {
    return (this.state.pushSubscriptions ?? []).filter((s) => s.userId === userId);
  }

  upsertPushSubscription(record: PushSubscriptionRecord): PushSubscriptionRecord {
    const list = (this.state.pushSubscriptions ??= []);
    const idx = list.findIndex((s) => s.endpoint === record.endpoint);
    if (idx !== -1) {
      list[idx] = { ...list[idx], ...record, updatedAt: new Date().toISOString() };
      this.persist();
      return list[idx];
    }
    list.push(record);
    this.persist();
    return record;
  }

  removePushSubscription(endpoint: string, userId?: string): boolean {
    const list = this.state.pushSubscriptions ?? [];
    const before = list.length;
    this.state.pushSubscriptions = list.filter(
      (s) => !(s.endpoint === endpoint && (!userId || s.userId === userId))
    );
    const removed = this.state.pushSubscriptions.length !== before;
    if (removed) this.persist();
    return removed;
  }

  // --- Webhook Deduplication ---
  hasProcessedWebhook(eventId: string): boolean {
    return this.state.processedWebhookIds.includes(eventId);
  }

  markWebhookProcessed(eventId: string) {
    this.state.processedWebhookIds.push(eventId);
    if (this.state.processedWebhookIds.length > 5000) {
      this.state.processedWebhookIds.splice(0, 1000);
    }
    this.persist();
  }
}
