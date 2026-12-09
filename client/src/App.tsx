import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  ArrowRightLeft,
  Bell,
  BellOff,
  BookOpen,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  FileText,
  Film,
  Forward,
  History,
  LogOut,
  Megaphone,
  MessageSquare,
  MessageSquarePlus,
  MoreHorizontal,
  PanelRight,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Reply,
  RotateCcw,
  Search,
  Send,
  Smile,
  Trash2,
  UserCheck,
  Users,
  Video,
  X,
  Zap,
} from 'lucide-react';
import { api, connectRealtime, getStoredToken, resolveAssetUrl, resolveDownloadUrl, sendRealtimeTyping, setStoredToken } from './api/client';
import { PublicDemoNotice } from './components/PublicDemoNotice';
import { AuthScreen } from './components/AuthScreen';
import { GroupManageModal } from './components/GroupManageModal';
import { UserAvatar } from './components/UserAvatar';
import { UserDirectoryModal } from './components/UserDirectoryModal';
import { VideoNotePlayer } from './components/VideoNotePlayer';
import { VideoNoteRecorderModal } from './components/VideoNoteRecorderModal';
import { MediaViewerModal } from './components/MediaViewerModal';
import { MessageContextMenu, type MessageContextMenuState } from './components/MessageContextMenu';
import { isCircleAttachment, normalizeConversationPreview, resolveMessageVideoNote } from './utils/circleMedia';
import { formatUserDisplayName, formatUserInitials } from './utils/userDisplay';
import { applyAccentTokensToDom, triggerThemeCrossfade, VALID_THEME_ACCENTS } from './utils/horizonThemes';
import { VoiceMessagePlayer } from './components/VoiceMessagePlayer';
import { VoiceRecorderButton } from './components/VoiceRecorderButton';
import { AttachmentMenu, type ValidatedAttachmentFile } from './components/AttachmentMenu';
import { BroadcastWorkspace } from './components/BroadcastWorkspace';
import { TelegramWorkspace } from './components/TelegramWorkspace';
import { EmojiLibrary } from './components/EmojiLibrary';
import { EmojiStickerPicker } from './components/EmojiStickerPicker';
import { HelpAboutPage } from './components/HelpAboutPage';
import { OrgSelector } from './components/OrgSelector';
import { SettingsMenu } from './components/SettingsMenu';
import { StickerCreatorModal } from './components/StickerCreatorModal';
import { VideoMessagePlayer } from './components/VideoMessagePlayer';
import { WhatsAppStickerImportModal } from './components/WhatsAppStickerImportModal';
import { InterfaceSettings, InteractionDialog, ReactionSettings } from './components/InteractionSettings';
import { ReactionChips } from './components/MessageReactionControls';
import { MessageStatusChecks } from './components/MessageStatusChecks';
import { useWorkspaceLayout } from './components/workspaceLayout';
import { DEFAULT_INTERFACE, DEFAULT_REACTIONS, isReactionEmoji, type PreferencesPatch } from '../../server/src/interactionPreferences';
import { formatDurationShort, formatFileSize, validateAttachmentFile } from './utils/mediaValidation';
import {
  disablePushNotifications,
  enablePushNotifications,
  getActivePushState,
  syncExistingPushSubscription,
  type PushSupportState,
} from './utils/pushNotifications';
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
  PublicUserProfile,
  QuickReply,
  ReactionChange,
  Sticker,
  StickerPack,
  ThemeAccent,
  ThemePreference,
  TransferAuditRecord,
  TransferRequest,
  User,
  UserStickerState,
  WhatsAppStatus,
} from './types';

type ListTab = 'all' | 'groups';
type WorkspaceSection = 'dialogs' | 'broadcasts' | 'telegram';

interface ToastItem {
  id: string;
  text: string;
  tone: 'info' | 'error' | 'amber' | 'success';
  conversationId?: string;
}

const DEFAULT_EMOJI_PREFS: EmojiPreferences = {
  userId: '',
  recent: ['👍', '✅', '🙏', '😊', '🔥'],
  frequent: { '👍': 5, '✅': 4, '🙏': 3 },
  favorites: ['✅', '👍', '🙏'],
  skinTone: '',
};

const ROLE_LABELS: Record<string, string> = {
  admin: 'Администратор',
  manager: 'Менеджер',
  employee: 'Сотрудник',
};

function getSenderToneIndex(key: string): number {
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return hash % 6;
}

function formatMessagePreviewText(msg: Message): string {
  if (msg.deletedAt) return 'Сообщение удалено';
  if (msg.videoNote || isCircleAttachment(msg.attachment)) return 'Видеокружок';
  if (msg.voice) return 'Голосовое сообщение';
  if (msg.stickerUrl) return 'Стикер';
  if (msg.attachment?.kind === 'video') return 'Видео';
  if (msg.attachment?.kind === 'image') return 'Фото';
  if (msg.attachment?.kind === 'document') {
    return `Файл: ${msg.attachment.fileName}`;
  }
  return msg.text;
}

function upsertMessage(list: Message[], incoming: Message): Message[] {
  if (list.some((m) => m.id === incoming.id)) {
    return list.map((m) => (m.id === incoming.id ? { ...m, ...incoming } : m));
  }
  return [...list, incoming];
}

function nowLocalTimeLabel(): string {
  return new Date().toTimeString().slice(0, 5);
}

function applyThemeToDom(pref: ThemePreference) {
  const root = document.documentElement;
  if (pref === 'system') {
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    root.setAttribute('data-theme', prefersDark ? 'dark' : 'light');
  } else {
    root.setAttribute('data-theme', pref);
  }
}

function getInitials(name: string): string {
  const clean = name.replace(/^Группа:\s*/i, '').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase() || 'NX';
}

function formatDueChip(dueAt: number | null, nowMs: number): { text: string; overdue: boolean } | null {
  if (!dueAt) return null;
  const diffMin = Math.ceil((dueAt - nowMs) / 60_000);
  if (diffMin > 0) return { text: `Ответить через ${diffMin} мин`, overdue: false };
  return { text: `Просрочено ${Math.max(1, -diffMin)} мин`, overdue: true };
}

export function App() {
  // Auth & User State
  const [user, setUser] = useState<User | null>(null);
  const [demoUsers, setDemoUsers] = useState<User[]>([]);
  const [authReady, setAuthReady] = useState(false);
  const [needsAuth, setNeedsAuth] = useState(false);
  const [bootError, setBootError] = useState('');
  const [whatsappStatus, setWhatsappStatus] = useState<WhatsAppStatus | null>(null);
  const [pushState, setPushState] = useState<PushSupportState>('unsupported');
  const [pushBusy, setPushBusy] = useState(false);
  const [pushBannerDismissed, setPushBannerDismissed] = useState(() => {
    try {
      return localStorage.getItem('nexus_2_push_banner_dismissed') === '1';
    } catch {
      return false;
    }
  });

  // Theme
  const [theme, setTheme] = useState<ThemePreference>(() => {
    try {
      const saved = localStorage.getItem('nexus_2_theme') as ThemePreference | null;
      return saved === 'light' || saved === 'dark' || saved === 'system' ? saved : 'system';
    } catch {
      return 'system';
    }
  });
  const [themeAccent, setThemeAccent] = useState<ThemeAccent>(() => {
    try {
      const saved = localStorage.getItem('nexus_2_theme_accent') as ThemeAccent | null;
      return saved && VALID_THEME_ACCENTS.has(saved) ? saved : 'default';
    } catch {
      return 'default';
    }
  });

  useEffect(() => {
    const syncAccent = () => {
      const resolvedDark =
        theme === 'dark' ||
        (theme === 'system' && Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches));
      applyAccentTokensToDom(themeAccent, resolvedDark);
    };
    syncAccent();
    try {
      localStorage.setItem('nexus_2_theme_accent', themeAccent);
    } catch {
      // ignore storage quota errors
    }
    if (theme === 'system' && window.matchMedia) {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      mq.addEventListener('change', syncAccent);
      return () => mq.removeEventListener('change', syncAccent);
    }
    return undefined;
  }, [theme, themeAccent]);

  // Workspace Data
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [activeOrgId, setActiveOrgId] = useState<string>('');
  const [section, setSection] = useState<WorkspaceSection>('dialogs');
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [labels, setLabels] = useState<CustomLabel[]>([]);
  const [quickReplies, setQuickReplies] = useState<QuickReply[]>([]);
  const [orgMembers, setOrgMembers] = useState<OrgMember[]>([]);
  const [broadcasts, setBroadcasts] = useState<Broadcast[]>([]);

  // Active Conversation
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [pendingTransfer, setPendingTransfer] = useState<TransferRequest | null>(null);
  const [transferAudit, setTransferAudit] = useState<TransferAuditRecord[]>([]);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);

  // Filters & UI Popovers
  const [activePage, setActivePage] = useState<'workspace' | 'help'>(() =>
    typeof window !== 'undefined' && window.location.pathname === '/help' ? 'help' : 'workspace'
  );
  const [tab, setTab] = useState<ListTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [globalPeople, setGlobalPeople] = useState<PublicUserProfile[]>([]);
  const [searchingPeople, setSearchingPeople] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [openPop, setOpenPop] = useState<null | 'picker' | 'quick' | 'actions' | 'new' | 'attachment'>(null);
  const [interfacePrefs, setInterfacePrefs] = useState(DEFAULT_INTERFACE);
  const [reactionPrefs, setReactionPrefs] = useState(DEFAULT_REACTIONS);
  const [settings, setSettings] = useState<'interface' | 'reactions' | null>(null);
  const [contextMenu, setContextMenu] = useState<MessageContextMenuState | null>(null);
  const [selectedMsgIds, setSelectedMsgIds] = useState<string[]>([]);
  const isSelectionMode = selectedMsgIds.length > 0;
  const toggleSelectMessage = useCallback((msgId: string) => {
    setSelectedMsgIds((prev) => (prev.includes(msgId) ? prev.filter((id) => id !== msgId) : [...prev, msgId]));
  }, []);
  const clearSelection = useCallback(() => setSelectedMsgIds([]), []);
  const [fullReactionId, setFullReactionId] = useState<string | null>(null);
  const [reactionDetailsId, setReactionDetailsId] = useState<string | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressOriginRef = useRef<{ x: number; y: number } | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [viewerMedia, setViewerMedia] = useState<MediaAttachment | null>(null);
  const [desktopDock, setDesktopDock] = useState(() => window.matchMedia?.('(min-width: 1000px)').matches ?? false);
  const reactionRequests = useRef(new Set<string>());
  const messagePointer = useRef<string | null>(null);
  const preferenceWrites = useRef(Promise.resolve());
  const activeMessageRequest = useRef(0);
  const activeConvRef = useRef(activeConvId);
  activeConvRef.current = activeConvId;
  const conversationsRef = useRef(conversations);
  conversationsRef.current = conversations;
  const sendQueueRef = useRef<Promise<void>>(Promise.resolve());
  const pendingTempIdsRef = useRef(new Set<string>());

  // Composer State
  const [draft, setDraft] = useState('');
  const [replyToMsg, setReplyToMsg] = useState<Message | null>(null);
  const [editingMsg, setEditingMsg] = useState<Message | null>(null);
  const [typingByConv, setTypingByConv] = useState<Record<string, { userName: string; until: number }>>({});
  const lastTypingSentRef = useRef<number>(0);
  const [pendingAttachments, setPendingAttachments] = useState<MediaAttachment[]>([]);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [sendingMsg, setSendingMsg] = useState(false);
  const [isDragOverChat, setIsDragOverChat] = useState(false);
  const dragDepthRef = useRef(0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Emoji & Stickers
  const [emojiPrefs, setEmojiPrefs] = useState<EmojiPreferences>(DEFAULT_EMOJI_PREFS);
  const [stickerPacks, setStickerPacks] = useState<StickerPack[]>([]);
  const [stickers, setStickers] = useState<Sticker[]>([]);
  const [stickerState, setStickerState] = useState<UserStickerState>({ userId: '', favoriteIds: [], recentIds: [] });
  const [whatsappImportNote, setWhatsappImportNote] = useState('');

  // Voice playback state (messageId -> { playing, progress })
  const [voiceState, setVoiceState] = useState<Record<string, { playing: boolean; pos: number }>>({});

  // Clock tick for SLA reminders & authoritative 15-second transfer countdown
  const [nowTick, setNowTick] = useState(() => Date.now());

  // Modals & Toasts
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [modal, setModal] = useState<
    | null
    | { type: 'org_create' }
    | { type: 'org_edit'; org: Organization }
    | { type: 'org_archive'; org: Organization }
    | { type: 'new_direct_chat' }
    | { type: 'new_user_group' }
    | { type: 'group_manage' }
    | { type: 'record_video_note' }
    | { type: 'new_contact' }
    | { type: 'new_group' }
    | { type: 'rename_contact' }
    | { type: 'edit_phone' }
    | { type: 'custom_kind' }
    | { type: 'incoming_sim' }
    | { type: 'quick_replies' }
    | { type: 'forward'; messages: Message[] }
    | { type: 'transfer_audit' }
    | { type: 'create_sticker' }
    | { type: 'import_wa_stickers' }
    | { type: 'switch_user' }
  >(null);

  const pushToast = useCallback((text: string, tone: ToastItem['tone'] = 'info', conversationId?: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, text, tone, conversationId }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 6000);
  }, []);

  // Reset message multi-selection when switching conversations or pressing Escape
  useEffect(() => {
    setSelectedMsgIds([]);
  }, [activeConvId]);

  useEffect(() => {
    if (!isSelectionMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedMsgIds([]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isSelectionMode]);

  const handleBulkCopySelected = useCallback(() => {
    const selectedSet = new Set(selectedMsgIds);
    const texts = messages
      .filter((m) => selectedSet.has(m.id) && !m.deletedAt && m.text)
      .map((m) => m.text);
    if (!texts.length) {
      pushToast('В выбранных сообщениях нет текста.', 'info');
      return;
    }
    void navigator.clipboard?.writeText(texts.join('\n')).catch(() => {});
    pushToast(`Скопировано сообщений: ${texts.length}.`, 'info');
    setSelectedMsgIds([]);
  }, [selectedMsgIds, messages, pushToast]);

  const handleBulkDeleteSelected = useCallback(async () => {
    if (!user || !activeConvId) return;
    const selectedSet = new Set(selectedMsgIds);
    const deletable = messages.filter(
      (m) => selectedSet.has(m.id) && !m.deletedAt && (m.senderUserId === user.id || user.globalRole === 'admin')
    );
    if (!deletable.length) {
      pushToast('Выбранные сообщения нельзя удалить.', 'amber');
      return;
    }
    if (!window.confirm(`Удалить выбранные сообщения (${deletable.length})?`)) return;
    let deletedCount = 0;
    for (const msg of deletable) {
      try {
        const res = await api.deleteMessage(activeConvId, msg.id);
        setMessages((prev) => prev.map((item) => (item.id === msg.id ? res.message : item)));
        deletedCount++;
      } catch {
        // continue deleting remaining selected messages
      }
    }
    setSelectedMsgIds([]);
    if (deletedCount > 0) {
      pushToast(`Удалено сообщений: ${deletedCount}.`, 'info');
    }
  }, [user, activeConvId, selectedMsgIds, messages, pushToast]);

  // Apply theme & listen to OS theme changes when set to 'system'
  useEffect(() => {
    applyThemeToDom(theme);
    try {
      localStorage.setItem('nexus_2_theme', theme);
    } catch {
      // ignore
    }
    if (theme !== 'system' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyThemeToDom('system');
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, [theme]);

  // Track real visual viewport height so iOS Safari / Android Chrome on-screen keyboards never cover the composer
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const syncViewport = () => {
      document.documentElement.style.setProperty('--nx-vvh', `${Math.round(vv.height)}px`);
    };
    syncViewport();
    vv.addEventListener('resize', syncViewport);
    vv.addEventListener('scroll', syncViewport);
    return () => {
      vv.removeEventListener('resize', syncViewport);
      vv.removeEventListener('scroll', syncViewport);
      document.documentElement.style.removeProperty('--nx-vvh');
    };
  }, []);

  // Sync browser back/forward navigation with About & Help page (/help)
  useEffect(() => {
    const onPopState = () => {
      setActivePage(window.location.pathname === '/help' ? 'help' : 'workspace');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const openHelpPage = useCallback(() => {
    setOpenPop(null);
    setActivePage('help');
    if (window.location.pathname !== '/help') {
      window.history.pushState({ page: 'help' }, '', '/help');
    }
  }, []);

  const closeHelpPage = useCallback(() => {
    setActivePage('workspace');
    if (window.location.pathname === '/help') {
      window.history.pushState({ page: 'workspace' }, '', '/');
    }
  }, []);

  // 1-second timer for transfer countdowns & typing indicators (only active while signed in)
  useEffect(() => {
    if (!user) return;
    const id = window.setInterval(() => {
      setNowTick(Date.now());
    }, 500);
    return () => window.clearInterval(id);
  }, [user]);

  // Load stickers for authenticated user
  const loadStickers = useCallback(async () => {
    try {
      const data = await api.getStickers();
      setStickerPacks(data.packs);
      setStickers(data.stickers);
      setStickerState(data.userState);
      setWhatsappImportNote(data.whatsappImportNote);
    } catch {
      // non-fatal
    }
  }, []);

  // Load organizations
  const loadOrganizations = useCallback(async (preferredOrgId?: string) => {
    const res = await api.getOrganizations();
    setOrganizations(res.organizations);
    setActiveOrgId((prev) => {
      if (preferredOrgId && res.organizations.some((o) => o.id === preferredOrgId)) return preferredOrgId;
      if (prev && res.organizations.some((o) => o.id === prev)) return prev;
      return res.organizations[0]?.id || '';
    });
  }, []);

  // Load org workspace
  const loadOrgWorkspace = useCallback(async (orgId: string) => {
    if (!orgId) return;
    try {
      const [ws, bc] = await Promise.all([api.getOrgWorkspace(orgId), api.getBroadcasts(orgId)]);
      setConversations(ws.conversations);
      setLabels(ws.labels);
      setQuickReplies(ws.quickReplies);
      setOrgMembers(ws.members);
      setBroadcasts(bc.broadcasts);
      setWhatsappStatus(bc.whatsapp);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Ошибка загрузки организации.', 'error');
    }
  }, [pushToast]);

  // Load conversation messages
  const loadConversationMessages = useCallback(async (convId: string, markRead = true) => {
    const request = ++activeMessageRequest.current;
    try {
      const res = await api.getMessages(convId, markRead);
      if (activeConvRef.current !== convId || request !== activeMessageRequest.current) return;
      setMessages(res.messages);
      setPendingTransfer(res.pendingTransfer);
      setTransferAudit(res.transferAudit);
      setConversations((prev) =>
        prev.map((c) => (c.id === convId ? { ...c, ...res.conversation, pendingTransfer: res.pendingTransfer } : c))
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Ошибка загрузки сообщений.', 'error');
    }
  }, [pushToast]);

  const applyReaction = useCallback(({ conversationId, messageId, userId, emoji }: ReactionChange) => {
    if (activeConvRef.current !== conversationId) return;
    setMessages((previous) => previous.map((message) => {
      if (message.id !== messageId) return message;
      const reactions = (message.reactions || []).filter((reaction) => reaction.userId !== userId);
      if (emoji) reactions.push({ userId, emoji });
      return { ...message, reactions };
    }));
  }, []);

  // Bootstrap authentication (uses real login/register in production; auto-signs into demo Admin in local dev & public demo)
  const bootstrapSession = useCallback(
    async (explicitUserId?: string) => {
      setBootError('');
      setNeedsAuth(false);
      try {
        if (explicitUserId) await preferenceWrites.current;

        let availableDemoUsers: User[] = [];
        let demoDisabled = false;
        try {
          const usersRes = await api.getDemoUsers();
          availableDemoUsers = usersRes.users;
          setDemoUsers(usersRes.users);
        } catch (demoErr) {
          const status = (demoErr as { status?: number })?.status;
          if (status === 404) {
            demoDisabled = true;
            setDemoUsers([]);
          } else {
            throw demoErr;
          }
        }

        let token = getStoredToken();
        if (explicitUserId && !demoDisabled) {
          const loginRes = await api.login({ userId: explicitUserId });
          token = loginRes.token;
          setStoredToken(token);
          setUser(loginRes.user);
          setTheme(loginRes.preferences.theme);
          setWhatsappStatus(loginRes.whatsapp);
        } else if (!token) {
          if (demoDisabled || availableDemoUsers.length === 0) {
            setUser(null);
            setNeedsAuth(true);
            setAuthReady(true);
            return;
          }
          const loginRes = await api.login({ userId: 'u_admin' });
          token = loginRes.token;
          setStoredToken(token);
          setUser(loginRes.user);
          setTheme(loginRes.preferences.theme);
          setWhatsappStatus(loginRes.whatsapp);
        }

        const me = await api.me();
        setUser(me.user);
        setTheme(me.preferences.theme);
        setInterfacePrefs(me.preferences.interface || DEFAULT_INTERFACE);
        setReactionPrefs(me.preferences.reactions || DEFAULT_REACTIONS);
        setEmojiPrefs(me.emojiPreferences);
        setWhatsappStatus(me.whatsapp);

        await Promise.all([loadOrganizations(), loadStickers()]);
        setAuthReady(true);
      } catch (err) {
        const status = (err as { status?: number })?.status;
        // Stale/expired token handling
        if (!explicitUserId && getStoredToken()) {
          setStoredToken(null);
          try {
            const usersRes = await api.getDemoUsers();
            setDemoUsers(usersRes.users);
            const loginRes = await api.login({ userId: 'u_admin' });
            setStoredToken(loginRes.token);
            const me = await api.me();
            setUser(me.user);
            setTheme(me.preferences.theme);
            setInterfacePrefs(me.preferences.interface || DEFAULT_INTERFACE);
            setReactionPrefs(me.preferences.reactions || DEFAULT_REACTIONS);
            setEmojiPrefs(me.emojiPreferences);
            setWhatsappStatus(me.whatsapp);
            await Promise.all([loadOrganizations(), loadStickers()]);
            setAuthReady(true);
            return;
          } catch (inner) {
            const innerStatus = (inner as { status?: number })?.status;
            if (innerStatus === 404 || status === 401) {
              setDemoUsers([]);
              setUser(null);
              setNeedsAuth(true);
              setAuthReady(true);
              return;
            }
            setBootError(inner instanceof Error ? inner.message : 'Сервер NEXUS недоступен.');
          }
        } else if (status === 401) {
          setUser(null);
          setNeedsAuth(true);
        } else {
          setBootError(err instanceof Error ? err.message : 'Сервер NEXUS недоступен.');
        }
        setAuthReady(true);
      }
    },
    [loadOrganizations, loadStickers]
  );

  const handleLogout = useCallback(() => {
    void disablePushNotifications();
    setStoredToken(null);
    setModal(null);
    setOpenPop(null);
    setUser(null);
    setOrganizations([]);
    setActiveOrgId('');
    setConversations([]);
    setActiveConvId(null);
    setMessages([]);
    setNeedsAuth(true);
  }, []);

  const handleTogglePush = useCallback(async () => {
    if (pushBusy) return;
    setPushBusy(true);
    try {
      if (pushState === 'enabled') {
        const next = await disablePushNotifications();
        setPushState(next);
        pushToast('Уведомления на этом устройстве отключены.', 'info');
      } else {
        const res = await enablePushNotifications();
        setPushState(res.state);
        if (res.state === 'enabled') {
          pushToast('Уведомления NEXUS включены — сообщения придут даже на экран блокировки.', 'success');
        } else if (res.error) {
          pushToast(res.error, 'amber');
        }
      }
    } finally {
      setPushBusy(false);
    }
  }, [pushBusy, pushState, pushToast]);

  // Sync Web Push subscription state & listen for notification clicks from Service Worker
  useEffect(() => {
    if (!authReady || !user || demoUsers.length > 0) return;
    let cancelled = false;
    void (async () => {
      const state = await getActivePushState();
      if (!cancelled) setPushState(state);
      if (state === 'enabled') {
        await syncExistingPushSubscription();
      }
    })();

    const onSwMessage = (ev: MessageEvent) => {
      const data = ev.data as { type?: string; conversationId?: string } | undefined;
      if (data?.type === 'NEXUS_OPEN_CONV' && data.conversationId) {
        setSection('dialogs');
        setActiveConvId(data.conversationId);
        setMobileOpen(true);
      }
    };
    navigator.serviceWorker?.addEventListener?.('message', onSwMessage);
    return () => {
      cancelled = true;
      navigator.serviceWorker?.removeEventListener?.('message', onSwMessage);
    };
  }, [authReady, user, demoUsers.length]);

  // Open specific conversation or auto-join group invite link (`/?conv=...` or `/?join=...`)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const joinCode = params.get('join');
    if (joinCode) {
      try {
        sessionStorage.setItem('nexus_pending_join', joinCode);
      } catch {
        // ignore
      }
    }
  }, []);

  useEffect(() => {
    if (!authReady || !user || demoUsers.length > 0) return;
    let pendingJoin = '';
    try {
      pendingJoin = sessionStorage.getItem('nexus_pending_join') || '';
    } catch {
      pendingJoin = '';
    }
    if (!pendingJoin) return;
    try {
      sessionStorage.removeItem('nexus_pending_join');
    } catch {
      // ignore
    }
    const params = new URLSearchParams(window.location.search);
    if (params.has('join')) {
      params.delete('join');
      const cleanUrl = params.toString() ? `${window.location.pathname}?${params.toString()}` : window.location.pathname;
      window.history.replaceState({}, '', cleanUrl);
    }
    void api
      .joinGroupByInvite(pendingJoin)
      .then((res) => {
        setSection('dialogs');
        setConversations((prev) => {
          const exists = prev.some((c) => c.id === res.conversation.id);
          return exists ? prev.map((c) => (c.id === res.conversation.id ? res.conversation : c)) : [res.conversation, ...prev];
        });
        setActiveConvId(res.conversation.id);
        setMobileOpen(true);
        if (activeOrgId) void loadOrgWorkspace(activeOrgId);
        pushToast(res.joined ? `Вы присоединились к группе «${res.conversation.name}».` : `Открыта группа «${res.conversation.name}».`, 'success');
      })
      .catch((err) => {
        pushToast(err instanceof Error ? err.message : 'Ссылка-приглашение недействительна.', 'amber');
      });
  }, [authReady, user, demoUsers.length, activeOrgId, loadOrgWorkspace, pushToast]);

  useEffect(() => {
    if (!conversations.length) return;
    const params = new URLSearchParams(window.location.search);
    const targetConv = params.get('conv');
    if (targetConv && conversations.some((c) => c.id === targetConv)) {
      setSection('dialogs');
      setActiveConvId(targetConv);
      setMobileOpen(true);
      params.delete('conv');
      const cleanUrl = params.toString() ? `${window.location.pathname}?${params.toString()}` : window.location.pathname;
      window.history.replaceState({}, '', cleanUrl);
    }
  }, [conversations]);

  useEffect(() => {
    void bootstrapSession();
  }, [bootstrapSession]);

  // Reload org data when activeOrgId changes
  useEffect(() => {
    if (!authReady || !user || !activeOrgId) return;
    setActiveConvId(null);
    setMessages([]);
    setPendingTransfer(null);
    setPendingAttachments([]);
    setDraft('');
    setOpenPop(null);
    void loadOrgWorkspace(activeOrgId);
  }, [authReady, user, activeOrgId, loadOrgWorkspace]);

  // Load messages when activeConvId changes
  useEffect(() => {
    setContextMenu(null);
    setFullReactionId(null);
    setReactionDetailsId(null);
    setInspectorOpen(false);
    if (!activeConvId) return;
    setPendingAttachments([]);
    setReplyToMsg(null);
    setEditingMsg(null);
    setIsDragOverChat(false);
    dragDepthRef.current = 0;
    setOpenPop(null);
    void loadConversationMessages(activeConvId, true);
  }, [activeConvId, loadConversationMessages]);

  useEffect(() => {
    const query = window.matchMedia?.('(min-width: 1000px)');
    if (!query) return;
    const change = () => setDesktopDock(query.matches);
    query.addEventListener?.('change', change);
    return () => query.removeEventListener?.('change', change);
  }, []);

  // Real-time WebSocket subscription
  useEffect(() => {
    const token = getStoredToken();
    if (!authReady || !user || !token) return;

    const disconnect = connectRealtime(token, (ev) => {
      if (ev.type === 'connected') {
        const connectedPayload = ev.payload as { onlineUserIds?: string[] } | undefined;
        if (Array.isArray(connectedPayload?.onlineUserIds)) {
          const onlineSet = new Set(connectedPayload.onlineUserIds);
          setConversations((prev) =>
            prev.map((c) => (c.peerUserId ? { ...c, peerOnline: onlineSet.has(c.peerUserId) } : c))
          );
        }
        if (activeConvRef.current) void loadConversationMessages(activeConvRef.current, false);
        return;
      }
      if (ev.type === 'presence:updated') {
        const p = ev.payload as { userId?: string; online?: boolean; lastSeenAt?: string };
        if (p?.userId) {
          const isOnlineNow = Boolean(p.online);
          let matchedActivePeer = false;
          setConversations((prev) =>
            prev.map((c) => {
              if (c.peerUserId !== p.userId) return c;
              if (c.id === activeConvRef.current) matchedActivePeer = true;
              return {
                ...c,
                peerOnline: isOnlineNow,
                ...(p.lastSeenAt ? { peerLastSeenAt: p.lastSeenAt } : {}),
                ...(isOnlineNow && c.lastMessageDirection === 'out' && c.lastMessageDeliveryStatus === 'sent'
                  ? { lastMessageDeliveryStatus: 'delivered' as const }
                  : {}),
              };
            })
          );
          if (isOnlineNow && matchedActivePeer) {
            setMessages((prev) =>
              prev.map((m) =>
                m.direction === 'out' && m.deliveryStatus === 'sent'
                  ? { ...m, deliveryStatus: 'delivered' as const }
                  : m
              )
            );
          }
        }
        return;
      }
      if (ev.type === 'typing') {
        const p = ev.payload as { conversationId?: string; userId?: string; userName?: string };
        if (p?.conversationId && p.userId !== user.id) {
          const cid = p.conversationId;
          const until = Date.now() + 3600;
          setTypingByConv((prev) => ({ ...prev, [cid]: { userName: p.userName || 'Собеседник', until } }));
          window.setTimeout(() => {
            setTypingByConv((prev) => {
              const cur = prev[cid];
              if (!cur || cur.until > Date.now()) return prev;
              const next = { ...prev };
              delete next[cid];
              return next;
            });
          }, 3700);
        }
        return;
      }
      if (ev.type === 'message:reaction') {
        if (ev.organizationId === activeOrgId) {
          const change = ev.payload as ReactionChange;
          if (change.conversationId === activeConvRef.current) {
            applyReaction(change);
            // Refresh the authoritative snapshot if a timeline request was already in flight.
            void loadConversationMessages(change.conversationId, false);
          }
        }
        return;
      }
      if (ev.type === 'organization:updated') {
        void loadOrganizations();
        return;
      }

      const payload = ev.payload as {
        conversationId?: string;
        messageId?: string;
        senderUserId?: string;
        reason?: string;
        readByUserId?: string;
        message?: Message;
        conversation?: Conversation;
        transfer?: TransferRequest;
      };
      const targetConvId = payload?.conversationId || payload?.conversation?.id || payload?.transfer?.conversationId;
      const currentActiveConvId = activeConvRef.current;

      // Fast path #1: Real-time incoming / own message without HTTP refetch storm
      if (ev.type === 'message:new' && targetConvId && payload?.message) {
        const incomingRaw = payload.message;
        const knownConv = conversationsRef.current.find((c) => c.id === targetConvId);
        const isGroupConv = Boolean(knownConv?.isGroup || knownConv?.channelType === 'group' || payload.conversation?.isGroup);
        const isPeerOrGroup = Boolean(knownConv?.channelType === 'direct' || isGroupConv || payload.conversation?.channelType === 'direct');
        const isOwn = payload.senderUserId === user.id || incomingRaw.senderUserId === user.id;
        const normalizedMsg: Message =
          incomingRaw.direction === 'sys'
            ? incomingRaw
            : {
                ...incomingRaw,
                direction: isPeerOrGroup ? (isOwn ? 'out' : 'in') : incomingRaw.direction,
              };

        const basePreview = formatMessagePreviewText(normalizedMsg);
        const listPreview =
          isGroupConv && !isOwn && normalizedMsg.senderName && !normalizedMsg.deletedAt
            ? `${normalizedMsg.senderName}: ${basePreview}`
            : basePreview;
        const isOpenAndVisible = targetConvId === currentActiveConvId && document.visibilityState !== 'hidden';

        if (isOwn) {
          // Own message: NEVER trigger loadOrgWorkspace / loadOrganizations / loadConversationMessages
          if (targetConvId === currentActiveConvId) {
            setMessages((prev) => {
              if (prev.some((m) => m.id === normalizedMsg.id)) {
                return upsertMessage(prev, normalizedMsg);
              }
              // If an optimistic temp message is in flight in this tab, HTTP response will reconcile it cleanly
              if (pendingTempIdsRef.current.size > 0) return prev;
              return [...prev, normalizedMsg];
            });
          }
          if (knownConv) {
            setConversations((prev) =>
              prev.map((c) =>
                c.id === targetConvId
                  ? {
                      ...c,
                      lastMessagePreview: listPreview,
                      lastMessageDirection: normalizedMsg.direction === 'sys' ? c.lastMessageDirection : 'out',
                      lastMessageDeliveryStatus: normalizedMsg.deliveryStatus ?? c.lastMessageDeliveryStatus,
                      lastMessageDeleted: Boolean(normalizedMsg.deletedAt),
                      lastActivityLabel: normalizedMsg.timeLabel || c.lastActivityLabel,
                      updatedAt: normalizedMsg.createdAt || new Date().toISOString(),
                    }
                  : c
              )
            );
          } else if (ev.organizationId === activeOrgId) {
            void loadOrgWorkspace(activeOrgId);
          }
          return;
        }

        // Foreign message from another participant: append directly in 0ms without GET /messages!
        if (targetConvId === currentActiveConvId) {
          setMessages((prev) => upsertMessage(prev, normalizedMsg));
          if (isOpenAndVisible) {
            void api.markConversationRead(targetConvId).catch(() => {});
          }
        }

        if (knownConv) {
          setConversations((prev) =>
            prev.map((c) =>
              c.id === targetConvId
                ? {
                    ...c,
                    status: payload.conversation?.status ?? c.status,
                    lastMessagePreview: listPreview,
                    lastMessageDirection: normalizedMsg.direction === 'sys' ? c.lastMessageDirection : 'in',
                    lastMessageDeliveryStatus: normalizedMsg.deliveryStatus ?? c.lastMessageDeliveryStatus,
                    lastMessageDeleted: Boolean(normalizedMsg.deletedAt),
                    lastActivityLabel: normalizedMsg.timeLabel || c.lastActivityLabel,
                    updatedAt: normalizedMsg.createdAt || new Date().toISOString(),
                    unreadCount: isOpenAndVisible ? 0 : (c.unreadCount || 0) + 1,
                  }
                : c
            )
          );
        } else if (ev.organizationId === activeOrgId) {
          void loadOrgWorkspace(activeOrgId);
        }
        return;
      }

      // Fast path #2: Message edited or deleted
      if (ev.type === 'message:updated' && targetConvId && payload?.message) {
        const updatedRaw = payload.message;
        const knownConv = conversationsRef.current.find((c) => c.id === targetConvId);
        const isPeerOrGroup = Boolean(knownConv?.channelType === 'direct' || knownConv?.channelType === 'group' || knownConv?.isGroup);
        const normalizedUpdated: Message =
          updatedRaw.direction === 'sys'
            ? updatedRaw
            : {
                ...updatedRaw,
                direction: isPeerOrGroup && updatedRaw.senderUserId ? (updatedRaw.senderUserId === user.id ? 'out' : 'in') : updatedRaw.direction,
              };
        if (targetConvId === currentActiveConvId) {
          setMessages((prev) => prev.map((m) => (m.id === normalizedUpdated.id ? { ...m, ...normalizedUpdated } : m)));
        }
        if (knownConv) {
          const preview = formatMessagePreviewText(normalizedUpdated);
          setConversations((prev) =>
            prev.map((c) =>
              c.id === targetConvId
                ? {
                    ...c,
                    lastMessageDeleted: Boolean(normalizedUpdated.deletedAt),
                    ...(normalizedUpdated.deletedAt ? { lastMessagePreview: 'Сообщение удалено' } : { lastMessagePreview: preview }),
                  }
                : c
            )
          );
        }
        return;
      }

      // Fast path #3: Instant read receipts (2 green checkmarks in 0ms without GET /messages)
      if (ev.type === 'conversation:updated' && payload?.reason === 'read' && targetConvId) {
        const readByOther = Boolean(payload.readByUserId && payload.readByUserId !== user.id);
        if (readByOther) {
          if (targetConvId === currentActiveConvId) {
            setMessages((prev) =>
              prev.map((m) =>
                m.direction === 'out' && m.deliveryStatus && m.deliveryStatus !== 'read' && m.deliveryStatus !== 'failed'
                  ? { ...m, deliveryStatus: 'read' as const }
                  : m
              )
            );
          }
          setConversations((prev) =>
            prev.map((c) =>
              c.id === targetConvId && c.lastMessageDirection === 'out'
                ? { ...c, lastMessageDeliveryStatus: 'read' as const }
                : c
            )
          );
        } else {
          setConversations((prev) =>
            prev.map((c) => (c.id === targetConvId ? { ...c, unreadCount: 0 } : c))
          );
        }
        return;
      }

      // Fallback for structural updates (transfers, pinning, rename, archive, group settings)
      if (ev.organizationId && ev.organizationId === activeOrgId) {
        void loadOrgWorkspace(activeOrgId);
      }
      if (targetConvId && targetConvId === currentActiveConvId) {
        void loadConversationMessages(currentActiveConvId, false);
      }
      if (ev.type === 'transfer:expired' && payload?.transfer) {
        pushToast(`Время подтверждения передачи (${payload.transfer.toUserName}) истекло. Прежний ответственный сохранён.`, 'amber');
      }
      if (ev.type === 'transfer:rejected' && payload?.transfer) {
        pushToast(`Передача сотруднику ${payload.transfer.toUserName} отклонена. Прежний ответственный сохранён.`, 'amber');
      }
    });

    return disconnect;
  }, [authReady, user, activeOrgId, loadOrganizations, loadOrgWorkspace, loadConversationMessages, applyReaction, pushToast]);

  // Mark active conversation as read when returning to a previously backgrounded tab
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && activeConvRef.current) {
        void loadConversationMessages(activeConvRef.current, true);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [loadConversationMessages]);

  // Auto-refresh pending transfer right after server deadline passes
  useEffect(() => {
    if (!pendingTransfer || pendingTransfer.status !== 'pending') return;
    const msLeft = pendingTransfer.expiresAt - Date.now();
    if (msLeft <= 0) {
      if (activeConvId) void loadConversationMessages(activeConvId, false);
      return;
    }
    const timer = window.setTimeout(() => {
      if (activeConvId) void loadConversationMessages(activeConvId, false);
    }, msLeft + 250);
    return () => window.clearTimeout(timer);
  }, [pendingTransfer, activeConvId, loadConversationMessages]);

  // Scroll to bottom when new messages arrive
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, activeConvId]);

  // Telegram-style live global user search directly from the main search input
  useEffect(() => {
    const q = searchQuery.trim();
    if (!authReady || !user || !q) {
      setGlobalPeople([]);
      setSearchingPeople(false);
      return;
    }
    let cancelled = false;
    setSearchingPeople(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await api.searchUsers(q);
        if (!cancelled) setGlobalPeople(res.users);
      } catch {
        if (!cancelled) setGlobalPeople([]);
      } finally {
        if (!cancelled) setSearchingPeople(false);
      }
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [authReady, user, searchQuery]);

  const handleOpenDirectFromSearch = useCallback(
    async (target: PublicUserProfile) => {
      try {
        const res = await api.createDirectChat(target.id, activeOrgId || undefined);
        setSection('dialogs');
        setSearchQuery('');
        setGlobalPeople([]);
        setConversations((prev) => {
          const exists = prev.some((c) => c.id === res.conversation.id);
          return exists ? prev.map((c) => (c.id === res.conversation.id ? res.conversation : c)) : [res.conversation, ...prev];
        });
        setActiveConvId(res.conversation.id);
        setMobileOpen(true);
        if (activeOrgId) void loadOrgWorkspace(activeOrgId);
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Не удалось открыть чат.', 'error');
      }
    },
    [activeOrgId, loadOrgWorkspace, pushToast]
  );

  // Close popovers on outside click / Escape
  useEffect(() => {
    if (!openPop) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenPop(null);
    };
    const onClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest('[data-pop-root="true"]')) {
        setOpenPop(null);
      }
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClick);
    };
  }, [openPop]);

  // Simulated voice playback tick
  useEffect(() => {
    const activeIds = Object.entries(voiceState)
      .filter(([, s]) => s.playing)
      .map(([id]) => id);
    if (!activeIds.length) return;
    const timer = window.setInterval(() => {
      setVoiceState((prev) => {
        const next = { ...prev };
        for (const id of activeIds) {
          const msg = messages.find((m) => m.id === id);
          const dur = msg?.voice?.durationSeconds || 30;
          const cur = next[id];
          if (!cur) continue;
          const pos = Math.min(dur, cur.pos + 0.25);
          next[id] = { pos: pos >= dur ? 0 : pos, playing: pos < dur };
        }
        return next;
      });
    }, 250);
    return () => window.clearInterval(timer);
  }, [voiceState, messages]);

  const activeConv = useMemo(
    () => conversations.find((c) => c.id === activeConvId) || null,
    [conversations, activeConvId]
  );

  const pinnedMessage = useMemo(() => {
    if (!activeConv?.pinnedMessageId) return null;
    return messages.find((m) => m.id === activeConv.pinnedMessageId) || activeConv.pinnedMessage || null;
  }, [activeConv, messages]);

  const conversationMedia = useMemo(
    () => messages.map((m) => m.attachment).filter((a): a is MediaAttachment => Boolean(a)),
    [messages]
  );

  const needsReply = useCallback(
    (c: Conversation) =>
      c.status === 'open' && (c.tags.includes('Ответить') || Boolean(c.reminderDueAt) || (c.unreadCount > 0 && !c.isGroup)),
    []
  );

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return conversations.filter((c) => {
      if (tab === 'groups' && !c.isGroup) return false;
      if (q && !(c.name + ' ' + c.phone + ' ' + (c.lastMessagePreview || '') + ' ' + c.tags.join(' ')).toLowerCase().includes(q)) {
        return false;
      }
      return true;
    }).sort((a, b) => {
      const overdue = (c: Conversation) => c.status === 'open' && !!c.reminderDueAt && c.reminderDueAt < nowTick;
      return Number(overdue(b)) - Number(overdue(a)) || Number(needsReply(b)) - Number(needsReply(a));
    });
  }, [conversations, tab, searchQuery, needsReply, nowTick]);

  const summaryCounts = useMemo(() => {
    const needCount = conversations.filter(needsReply).length;
    const overdueCount = conversations.filter((c) => c.status === 'open' && c.reminderDueAt && c.reminderDueAt < nowTick).length;
    return { needCount, overdueCount };
  }, [conversations, needsReply, nowTick]);

  // ===========================================================================
  // Handlers
  // ===========================================================================
  const handleChangeTheme = async (next: ThemePreference) => {
    triggerThemeCrossfade();
    setTheme(next);
    try {
      await api.updatePreferences({ theme: next });
    } catch {
      // kept in localStorage
    }
  };

  const handleChangeThemeAccent = (next: ThemeAccent) => {
    triggerThemeCrossfade();
    setThemeAccent(next);
  };

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressOriginRef.current = null;
  };

  const savePersonalization = (patch: PreferencesPatch) => {
    if (patch.interface) setInterfacePrefs((previous) => ({ ...previous, ...patch.interface }));
    if (patch.reactions) setReactionPrefs((previous) => ({ ...previous, ...patch.reactions }));
    const token = getStoredToken();
    preferenceWrites.current = preferenceWrites.current.then(async () => {
      if (!token || token !== getStoredToken()) return;
      try {
        await api.updatePreferences(patch);
      } catch (error) {
        pushToast(error instanceof Error ? error.message : 'Не удалось сохранить настройки.', 'error');
      }
    });
  };

  const reactToMessage = async (message: Message, emoji: string, toggle = true) => {
    if (!user || message.conversationId !== activeConvId || !isReactionEmoji(emoji) || reactionRequests.current.has(message.id)) return;
    const current = message.reactions?.find((reaction) => reaction.userId === user.id)?.emoji;
    if (!toggle && current === emoji) return;
    reactionRequests.current.add(message.id);
    try {
      applyReaction(await api.setReaction(message.conversationId, message.id, toggle && current === emoji ? null : emoji));
    } catch (error) {
      pushToast(error instanceof Error ? error.message : 'Не удалось сохранить реакцию.', 'error');
    } finally {
      reactionRequests.current.delete(message.id);
    }
  };

  const inspectorVisible = Boolean(activeConv && section === 'dialogs' && inspectorOpen);
  const gestureEnabled = interfacePrefs.gestures && interfacePrefs.mode !== 'standard';
  const layout = useWorkspaceLayout({
    ready: authReady && Boolean(user) && activePage === 'workspace',
    docked: desktopDock && inspectorVisible,
    inspectorOpen: inspectorVisible,
    preferences: interfacePrefs,
    onInspectorChange: setInspectorOpen,
    onWidths: (widths) => savePersonalization({ interface: { widths } }),
  });
  const reactorNames = useMemo(() => new Map(orgMembers.map((member) => [member.userId, member.name])), [orgMembers]);
  const setAttachmentOpen = useCallback((open: boolean) => {
    setOpenPop((previous) => open ? 'attachment' : previous === 'attachment' ? null : previous);
  }, []);

  const handleInsertEmoji = (emoji: string) => {
    const ta = textareaRef.current;
    if (ta) {
      const start = ta.selectionStart ?? draft.length;
      const end = ta.selectionEnd ?? draft.length;
      const nextText = draft.slice(0, start) + emoji + draft.slice(end);
      setDraft(nextText);
      window.requestAnimationFrame(() => {
        ta.focus();
        const pos = start + emoji.length;
        ta.setSelectionRange(pos, pos);
      });
    } else {
      setDraft((prev) => prev + emoji);
    }

    // Persist recent & frequent emojis per authenticated user
    const nextRecent = [emoji, ...emojiPrefs.recent.filter((e) => e !== emoji)].slice(0, 32);
    const nextFreq = { ...emojiPrefs.frequent, [emoji]: (emojiPrefs.frequent[emoji] || 0) + 1 };
    const updated = { ...emojiPrefs, recent: nextRecent, frequent: nextFreq };
    setEmojiPrefs(updated);
    void api.saveEmojiPreferences({ recent: nextRecent, frequent: nextFreq }).catch(() => {});
  };

  const handleToggleFavoriteEmoji = (emoji: string) => {
    const exists = emojiPrefs.favorites.includes(emoji);
    const nextFavs = exists ? emojiPrefs.favorites.filter((e) => e !== emoji) : [emoji, ...emojiPrefs.favorites].slice(0, 32);
    setEmojiPrefs((p) => ({ ...p, favorites: nextFavs }));
    void api.saveEmojiPreferences({ favorites: nextFavs }).catch(() => {});
  };

  const handleChangeSkinTone = (tone: string) => {
    setEmojiPrefs((p) => ({ ...p, skinTone: tone }));
    void api.saveEmojiPreferences({ skinTone: tone }).catch(() => {});
  };

  const uploadValidatedAttachment = async (
    orgId: string,
    validated: ValidatedAttachmentFile
  ): Promise<MediaAttachment> => {
    const extra =
      validated.kind === 'video'
        ? {
            durationSeconds: validated.durationSeconds,
            thumbnailDataUrl: validated.thumbnailDataUrl || undefined,
          }
        : undefined;
    const res = await api.uploadMedia(orgId, validated.file, extra);
    return res.attachment;
  };

  const handleUploadAttachment = async (file: File): Promise<MediaAttachment | null> => {
    if (!activeOrgId) return null;
    setUploadingMedia(true);
    try {
      const validated = await validateAttachmentFile(file);
      return await uploadValidatedAttachment(activeOrgId, validated);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Ошибка загрузки файла.', 'error');
      return null;
    } finally {
      setUploadingMedia(false);
    }
  };

  const handleUploadMultipleFiles = async (files: File[]) => {
    if (!activeOrgId || !activeConvId || files.length === 0) return;
    const conversationId = activeConvId;
    setUploadingMedia(true);
    const uploadedBatch: MediaAttachment[] = [];
    try {
      for (const file of files) {
        try {
          const validated = await validateAttachmentFile(file);
          const attachment = await uploadValidatedAttachment(activeOrgId, validated);
          uploadedBatch.push(attachment);
        } catch (err) {
          pushToast(err instanceof Error ? err.message : `Ошибка загрузки файла «${file.name}».`, 'error');
        }
      }
      if (uploadedBatch.length > 0 && activeConvRef.current === conversationId) {
        setPendingAttachments((prev) => [...prev, ...uploadedBatch]);
      }
    } finally {
      setUploadingMedia(false);
    }
  };

  const handleSendMobileBatch = async (items: ValidatedAttachmentFile[], caption: string) => {
    if (!activeConv || activeConv.status === 'done' || !activeOrgId || items.length === 0) return;
    const conversationId = activeConv.id;
    setUploadingMedia(true);
    const uploaded: MediaAttachment[] = [];
    try {
      for (const item of items) {
        try {
          const attachment = await uploadValidatedAttachment(activeOrgId, item);
          uploaded.push(attachment);
        } catch (err) {
          pushToast(err instanceof Error ? err.message : `Ошибка загрузки файла «${item.file.name}».`, 'error');
        }
      }
    } finally {
      setUploadingMedia(false);
    }

    if (uploaded.length === 0 || activeConvRef.current !== conversationId) return;

    setSendingMsg(true);
    try {
      const trimmedCaption = caption.trim();
      for (let i = 0; i < uploaded.length; i++) {
        const res = await api.sendMessage(conversationId, {
          text: i === 0 ? trimmedCaption : '',
          attachmentId: uploaded[i].id,
        });
        setMessages((prev) => upsertMessage(prev, res.message));
        setConversations((prev) => prev.map((c) => (c.id === conversationId ? { ...c, ...res.conversation } : c)));
      }
      if (trimmedCaption && trimmedCaption === draft.trim()) {
        setDraft('');
      }
      setOpenPop(null);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Не удалось отправить вложения.', 'error');
      throw err;
    } finally {
      setSendingMsg(false);
    }
  };

  const jumpToMessage = useCallback((messageId: string) => {
    const el = document.getElementById(`msg-${messageId}`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMsgId(messageId);
    window.setTimeout(() => setHighlightedMsgId((cur) => (cur === messageId ? null : cur)), 2000);
  }, []);

  const handleSendVoiceMessage = async (file: File, durationSeconds: number) => {
    if (!activeConv || activeConv.status === 'done' || !activeOrgId) return;
    setUploadingMedia(true);
    try {
      const uploaded = await api.uploadMedia(activeOrgId, file, { durationSeconds });
      const res = await api.sendMessage(activeConv.id, {
        text: '',
        attachmentId: uploaded.attachment.id,
        replyToMessageId: replyToMsg?.id ?? null,
      });
      setMessages((prev) => upsertMessage(prev, res.message));
      setConversations((prev) => prev.map((c) => (c.id === activeConv.id ? { ...c, ...res.conversation } : c)));
      setReplyToMsg(null);
    } finally {
      setUploadingMedia(false);
    }
  };

  const handleSendVideoNote = async (file: File, durationSeconds: number) => {
    if (!activeConv || activeConv.status === 'done' || !activeOrgId || !user) return;
    const convId = activeConv.id;
    const orgId = activeOrgId;
    const replySnapshot = replyToMsg;
    const tempId = `temp_vnote_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const localBlobUrl = URL.createObjectURL(file);
    const nowIso = new Date().toISOString();
    const timeLabel = nowLocalTimeLabel();

    const optimisticCircle: Message = {
      id: tempId,
      conversationId: convId,
      organizationId: orgId,
      direction: 'out',
      senderUserId: user.id,
      senderName: user.name,
      senderAvatarUrl: user.avatarUrl ?? null,
      senderInitials: user.avatarInitials,
      text: '',
      replyTo: replySnapshot
        ? {
            id: replySnapshot.id,
            senderName: replySnapshot.senderName || activeConv.name,
            text: formatMessagePreviewText(replySnapshot).slice(0, 120),
          }
        : null,
      videoNote: {
        durationSeconds: Math.max(1, Math.round(durationSeconds || 1)),
        url: localBlobUrl,
        mimeType: file.type || 'video/webm',
      },
      deliveryStatus: 'queued',
      createdAt: nowIso,
      timeLabel,
    };

    pendingTempIdsRef.current.add(tempId);
    setReplyToMsg(null);
    setMessages((prev) => [...prev, optimisticCircle]);
    setConversations((prev) =>
      prev.map((c) =>
        c.id === convId
          ? {
              ...c,
              lastMessagePreview: 'Видеокружок',
              lastMessageDirection: 'out' as const,
              lastMessageDeliveryStatus: 'queued' as const,
              lastMessageDeleted: false,
              lastActivityLabel: timeLabel,
              updatedAt: nowIso,
            }
          : c
      )
    );

    try {
      const uploaded = await api.uploadMedia(orgId, file, { durationSeconds, mediaPurpose: 'video_note' });
      const res = await api.sendMessage(convId, {
        text: '',
        attachmentId: uploaded.attachment.id,
        replyToMessageId: replySnapshot?.id ?? null,
        isVideoNote: true,
      });
      setMessages((prev) => {
        const hasReal = prev.some((m) => m.id === res.message.id);
        if (hasReal) {
          return prev
            .filter((m) => m.id !== tempId)
            .map((m) => (m.id === res.message.id ? { ...m, ...res.message } : m));
        }
        return prev.map((m) => (m.id === tempId ? res.message : m));
      });
      setConversations((prev) => prev.map((c) => (c.id === convId ? { ...c, ...res.conversation } : c)));
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      pushToast(err instanceof Error ? err.message : 'Не удалось отправить видеокружок.', 'error');
    } finally {
      pendingTempIdsRef.current.delete(tempId);
      window.setTimeout(() => URL.revokeObjectURL(localBlobUrl), 2000);
    }
  };

  const handleDeleteMessage = async (msg: Message) => {
    if (!activeConv) return;
    try {
      const res = await api.deleteMessage(activeConv.id, msg.id);
      setMessages((prev) => prev.map((m) => (m.id === msg.id ? res.message : m)));
      if (editingMsg?.id === msg.id) {
        setEditingMsg(null);
        setDraft('');
      }
      pushToast('Сообщение удалено.', 'info');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Не удалось удалить сообщение.', 'error');
    }
  };

  const handleSendMessage = async () => {
    if (!activeConv || activeConv.status === 'done' || !user) return;
    const text = draft.trim();
    if (!text && pendingAttachments.length === 0) return;

    // 0ms Optimistic UI fast path for plain text messages (no input locking, sequential background delivery)
    if (!editingMsg && pendingAttachments.length === 0) {
      const convId = activeConv.id;
      const convOrgId = activeConv.organizationId;
      const convName = activeConv.name;
      const replySnapshot = replyToMsg;
      const tempId = `temp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const nowIso = new Date().toISOString();
      const timeLabel = nowLocalTimeLabel();

      const optimisticMsg: Message = {
        id: tempId,
        conversationId: convId,
        organizationId: convOrgId,
        direction: 'out',
        senderUserId: user.id,
        senderName: user.name,
        senderAvatarUrl: user.avatarUrl ?? null,
        senderInitials: user.avatarInitials,
        text,
        replyTo: replySnapshot
          ? {
              id: replySnapshot.id,
              senderName: replySnapshot.senderName || convName,
              text: formatMessagePreviewText(replySnapshot).slice(0, 120),
            }
          : null,
        deliveryStatus: 'queued',
        createdAt: nowIso,
        timeLabel,
      };

      pendingTempIdsRef.current.add(tempId);

      // Clear composer immediately & keep focus for Telegram-speed consecutive messaging
      setDraft('');
      setReplyToMsg(null);
      setOpenPop(null);
      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
        textareaRef.current.focus();
      }

      setMessages((prev) => [...prev, optimisticMsg]);
      setConversations((prev) =>
        prev.map((c) =>
          c.id === convId
            ? {
                ...c,
                lastMessagePreview: text,
                lastMessageDirection: 'out' as const,
                lastMessageDeliveryStatus: 'queued' as const,
                lastMessageDeleted: false,
                lastActivityLabel: timeLabel,
                updatedAt: nowIso,
              }
            : c
        )
      );

      // Preserve strict send order in background without blocking the UI
      sendQueueRef.current = sendQueueRef.current.then(async () => {
        try {
          const res = await api.sendMessage(convId, {
            text,
            attachmentId: null,
            replyToMessageId: replySnapshot?.id ?? null,
          });
          setMessages((prev) => {
            const alreadyHasReal = prev.some((m) => m.id === res.message.id);
            if (alreadyHasReal) {
              return prev
                .filter((m) => m.id !== tempId)
                .map((m) => (m.id === res.message.id ? { ...m, ...res.message } : m));
            }
            return prev.map((m) => (m.id === tempId ? res.message : m));
          });
          setConversations((prev) =>
            prev.map((c) => {
              if (c.id !== convId) return c;
              // Do not overwrite a newer in-flight optimistic message preview in the sidebar
              const stillSendingNewer = pendingTempIdsRef.current.size > 1;
              if (stillSendingNewer) return c;
              return { ...c, ...res.conversation };
            })
          );
        } catch (err) {
          setMessages((prev) => prev.filter((m) => m.id !== tempId));
          setDraft((current) => (current.trim() ? current : text));
          if (replySnapshot) setReplyToMsg((current) => current ?? replySnapshot);
          pushToast(err instanceof Error ? err.message : 'Не удалось отправить сообщение.', 'error');
        } finally {
          pendingTempIdsRef.current.delete(tempId);
        }
      });
      return;
    }

    if (sendingMsg) return;
    setSendingMsg(true);
    try {
      if (editingMsg) {
        if (!text) return;
        const res = await api.editMessage(activeConv.id, editingMsg.id, text);
        setMessages((prev) => prev.map((m) => (m.id === editingMsg.id ? res.message : m)));
        setEditingMsg(null);
      } else {
        for (let i = 0; i < pendingAttachments.length; i++) {
          const res = await api.sendMessage(activeConv.id, {
            text: i === 0 ? text : '',
            attachmentId: pendingAttachments[i].id,
            replyToMessageId: i === 0 ? replyToMsg?.id ?? null : null,
          });
          setMessages((prev) => upsertMessage(prev, res.message));
          setConversations((prev) => prev.map((c) => (c.id === activeConv.id ? { ...c, ...res.conversation } : c)));
        }
      }
      setDraft('');
      setReplyToMsg(null);
      setPendingAttachments([]);
      setOpenPop(null);
      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
        textareaRef.current.focus();
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Не удалось отправить сообщение.', 'error');
    } finally {
      setSendingMsg(false);
    }
  };

  const sendingStickerRef = useRef(false);

  const handleSendSticker = async (sticker: Sticker) => {
    if (!activeConv || activeConv.status === 'done' || sendingStickerRef.current) return;
    sendingStickerRef.current = true;
    const convId = activeConv.id;
    try {
      const res = await api.sendMessage(convId, { stickerId: sticker.id });
      setMessages((prev) => upsertMessage(prev, res.message));
      setConversations((prev) => prev.map((c) => (c.id === convId ? { ...c, ...res.conversation } : c)));
      setOpenPop(null);
      void loadStickers();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Не удалось отправить стикер.', 'error');
    } finally {
      sendingStickerRef.current = false;
    }
  };

  const handleCompleteConversation = async () => {
    if (!activeConv) return;
    try {
      const res = await api.completeConversation(activeConv.id);
      setConversations((prev) => prev.map((c) => (c.id === activeConv.id ? { ...c, ...res.conversation } : c)));
      setMessages((prev) => upsertMessage(prev, res.message));
      setDraft('');
      setPendingAttachments([]);
      setOpenPop(null);
      pushToast('Диалог завершён.', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Ошибка завершения диалога.', 'error');
    }
  };

  const handleReopenConversation = async () => {
    if (!activeConv) return;
    try {
      const res = await api.reopenConversation(activeConv.id);
      setConversations((prev) => prev.map((c) => (c.id === activeConv.id ? { ...c, ...res.conversation } : c)));
      pushToast('Диалог открыт снова.', 'success');
      window.setTimeout(() => textareaRef.current?.focus(), 60);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Ошибка открытия диалога.', 'error');
    }
  };

  const handlePinMessage = async (msgId: string | null) => {
    if (!activeConv) return;
    try {
      const res = await api.pinMessage(activeConv.id, msgId);
      setConversations((prev) => prev.map((c) => (c.id === activeConv.id ? { ...c, ...res.conversation } : c)));
      setMessages((prev) => prev.map((m) => ({ ...m, pinned: msgId !== null && m.id === msgId })));
      pushToast(msgId ? 'Сообщение закреплено.' : 'Сообщение откреплено.', 'info');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Ошибка закрепления.', 'error');
    }
  };

  const handleJumpToPinned = () => {
    if (!pinnedMessage) return;
    const el = document.getElementById(`msg-${pinnedMessage.id}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightedMsgId(pinnedMessage.id);
      window.setTimeout(() => {
        setHighlightedMsgId((cur) => (cur === pinnedMessage.id ? null : cur));
      }, 2400);
    }
  };

  const handleToggleTag = async (tagName: string) => {
    if (!activeConv) return;
    const exists = activeConv.tags.includes(tagName);
    const nextTags = exists ? activeConv.tags.filter((t) => t !== tagName) : [...activeConv.tags, tagName];
    const patch: Partial<Conversation> = { tags: nextTags };
    if (tagName === 'Ответить') {
      patch.reminderDueAt = exists ? null : Date.now() + 20 * 60_000;
    }
    const res = await api.updateConversation(activeConv.id, patch);
    setConversations((prev) => prev.map((c) => (c.id === activeConv.id ? { ...c, ...res.conversation } : c)));
  };

  const handleSetReminder = async (seconds: number | null) => {
    if (!activeConv) return;
    const dueAt = seconds === null ? null : Date.now() + seconds * 1000;
    const nextTags = dueAt && !activeConv.tags.includes('Ответить') ? [...activeConv.tags, 'Ответить'] : activeConv.tags;
    const res = await api.updateConversation(activeConv.id, { reminderDueAt: dueAt, tags: nextTags });
    setConversations((prev) => prev.map((c) => (c.id === activeConv.id ? { ...c, ...res.conversation } : c)));
    pushToast(dueAt ? 'Напоминание установлено.' : 'Напоминание снято.', 'info');
  };

  const handleRequestTransfer = async (toUserId: string) => {
    if (!activeConv || !toUserId) return;
    try {
      const res = await api.requestTransfer(activeConv.id, toUserId);
      setPendingTransfer(res.transfer);
      setOpenPop(null);
      pushToast(`Запрос передачи сотруднику ${res.transfer.toUserName} отправлен (15 сек на подтверждение).`, 'amber');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Не удалось запросить передачу.', 'error');
    }
  };

  const handleAcceptTransfer = async () => {
    if (!pendingTransfer || !activeConv) return;
    try {
      const res = await api.acceptTransfer(pendingTransfer.id);
      setPendingTransfer(null);
      await loadConversationMessages(activeConv.id, false);
      await loadOrgWorkspace(activeOrgId);
      pushToast(`Диалог передан сотруднику: ${res.transfer.toUserName}`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Ошибка подтверждения передачи.', 'error');
      await loadConversationMessages(activeConv.id, false);
    }
  };

  const handleRejectTransfer = async () => {
    if (!pendingTransfer || !activeConv) return;
    try {
      await api.rejectTransfer(pendingTransfer.id);
      setPendingTransfer(null);
      await loadConversationMessages(activeConv.id, false);
      pushToast('Передача отклонена. Прежний ответственный сохранён.', 'amber');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Ошибка отклонения передачи.', 'error');
    }
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    if (!activeConv || activeConv.status === 'done') return;
    const directFiles = Array.from(e.clipboardData?.files || []);
    const itemFiles = Array.from(e.clipboardData?.items || [])
      .filter((item) => item.kind === 'file')
      .map((item) => item.getAsFile())
      .filter((f): f is File => Boolean(f));
    const files = directFiles.length > 0 ? directFiles : itemFiles;
    if (files.length === 0) return;
    e.preventDefault();
    await handleUploadMultipleFiles(files);
  };

  const canDropFilesOnChat = Boolean(section === 'dialogs' && activeConv && activeConv.status === 'open');

  const handleChatDragEnter = (e: React.DragEvent<HTMLElement>) => {
    if (!canDropFilesOnChat) return;
    if (!Array.from(e.dataTransfer?.types || []).includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setIsDragOverChat(true);
  };

  const handleChatDragOver = (e: React.DragEvent<HTMLElement>) => {
    if (!canDropFilesOnChat) return;
    if (!Array.from(e.dataTransfer?.types || []).includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleChatDragLeave = (e: React.DragEvent<HTMLElement>) => {
    if (!canDropFilesOnChat) return;
    if (!Array.from(e.dataTransfer?.types || []).includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setIsDragOverChat(false);
  };

  const handleChatDrop = (e: React.DragEvent<HTMLElement>) => {
    if (!canDropFilesOnChat) return;
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsDragOverChat(false);
    const dropped = Array.from(e.dataTransfer?.files || []);
    if (dropped.length > 0) {
      void handleUploadMultipleFiles(dropped);
    }
  };

  // Dedicated About & Help page (accessible even directly via /help refresh, preserving workspace state)
  if (activePage === 'help') {
    return <HelpAboutPage whatsappStatus={whatsappStatus} onBack={closeHelpPage} />;
  }

  // Boot / Error screen
  if (!authReady) {
    return (
      <div style={{ height: '100dvh', display: 'grid', placeItems: 'center', background: 'var(--bg-canvas)' }}>
        <div className="mono" style={{ fontSize: 13, color: 'var(--ink-muted)' }}>
          NEXUS 2.0 // Инициализация терминала...
        </div>
      </div>
    );
  }

  if (needsAuth) {
    return <AuthScreen onAuthenticated={bootstrapSession} />;
  }

  if (bootError || !user) {
    return (
      <div style={{ height: '100dvh', display: 'grid', placeItems: 'center', padding: 24, background: 'var(--bg-canvas)' }}>
        <div className="nx-card" style={{ maxWidth: 440, width: '100%' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="nx-logo">NX</span>
            <h2 style={{ margin: 0, fontSize: 16 }}>NEXUS 2.0 — Нет связи с сервером</h2>
          </div>
          <div className="nx-alert nx-alert-red">{bootError || 'Не удалось подключиться к backend API.'}</div>
          <div style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
            Убедитесь, что запущен локальный сервер (`npm run dev`) на порту 3001, и повторите попытку.
          </div>
          <button type="button" className="nx-btn nx-btn-primary" onClick={() => void bootstrapSession()}>
            Повторить подключение
          </button>
        </div>
      </div>
    );
  }

  const transferSecondsLeft = pendingTransfer ? Math.max(0, Math.ceil((pendingTransfer.expiresAt - nowTick) / 1000)) : 0;
  const activeOrg = organizations.find((o) => o.id === activeOrgId) || null;
  const canAcceptTransfer =
    pendingTransfer && (pendingTransfer.toUserId === user.id || activeOrg?.myRole === 'admin');
  const emojiLibrary = { emojiPrefs, onToggleFavoriteEmoji: handleToggleFavoriteEmoji, onChangeSkinTone: handleChangeSkinTone };
  const fullReactionMessage = messages.find((message) => message.id === fullReactionId && message.conversationId === activeConvId);
  const reactionDetails = messages.find((message) => message.id === reactionDetailsId && message.conversationId === activeConvId)?.reactions;
  const canDoubleReact = (target: EventTarget) => reactionPrefs.doubleClick && messagePointer.current === 'mouse' &&
    target instanceof Element && !target.closest('button, a, input, select, textarea, audio, video, img, .nx-video-card, [contenteditable], [data-no-double-reaction]') &&
    !window.getSelection()?.toString();

  const isMobileInChat = mobileOpen && section === 'dialogs' && Boolean(activeConv);

  return (
    <div ref={layout.shell} className={`nx-shell ${mobileOpen ? 'mobile-open' : ''} ${isMobileInChat ? 'mobile-in-chat' : ''}`}
      data-inspector-open={inspectorVisible} data-animation={interfacePrefs.animation} data-interaction-mode={interfacePrefs.mode}>
      {/* =====================================================================
          LEFT SIDEBAR — Swiss Terminal Navigation & Conversation Queue
         ===================================================================== */}
      <aside className="nx-sidebar">
        <PublicDemoNotice />
        <div className="nx-sidebar-top">
          <div className="nx-brand-row">
            <div className="nx-brand">
              <span className="nx-logo">NX</span>
              <div className="nx-brand-text">
                <span className="nx-brand-name">NEXUS</span>
                <span className="nx-brand-ver">2.0</span>
              </div>
            </div>

            <div className="nx-top-actions">
              <div style={{ position: 'relative' }} data-pop-root="true">
                <button
                  type="button"
                  className="nx-btn nx-btn-primary nx-btn-icon"
                  title="Новый контакт или группа"
                  aria-label="Добавить контакт или группу"
                  onClick={() => setOpenPop(openPop === 'new' ? null : 'new')}
                >
                  <Plus size={16} />
                </button>
                {openPop === 'new' && (
                  <div className="nx-dropdown nx-dropdown-right" style={{ minWidth: 218 }}>
                    <div style={{ padding: 4, display: 'flex', flexDirection: 'column', gap: 2 }}>
                      <button
                        type="button"
                        className="nx-menu-item"
                        onClick={() => {
                          setOpenPop(null);
                          setModal({ type: 'new_direct_chat' });
                        }}
                      >
                        <span className="nx-menu-item-left">
                          <MessageSquarePlus size={14} />
                          <span>Написать человеку</span>
                        </span>
                      </button>
                      <button
                        type="button"
                        className="nx-menu-item"
                        onClick={() => {
                          setOpenPop(null);
                          setModal({ type: 'new_user_group' });
                        }}
                      >
                        <span className="nx-menu-item-left">
                          <Users size={14} />
                          <span>Новый групповой чат</span>
                        </span>
                      </button>
                      <div style={{ height: 1, background: 'var(--border)', margin: '3px 6px' }} />
                      <button
                        type="button"
                        className="nx-menu-item"
                        onClick={() => {
                          setOpenPop(null);
                          setModal({ type: 'new_contact' });
                        }}
                      >
                        <span className="nx-menu-item-left">
                          <Plus size={14} />
                          <span>Новый контакт</span>
                        </span>
                      </button>
                      <button
                        type="button"
                        className="nx-menu-item"
                        onClick={() => {
                          setOpenPop(null);
                          setModal({ type: 'new_group' });
                        }}
                      >
                        <span className="nx-menu-item-left">
                          <Users size={14} />
                          <span>Новая группа WhatsApp</span>
                        </span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* P0: Compact 3-dot settings menu replacing standalone theme toggle */}
              <SettingsMenu
                theme={theme}
                onChangeTheme={handleChangeTheme}
                themeAccent={themeAccent}
                onChangeThemeAccent={handleChangeThemeAccent}
                onOpenHelp={openHelpPage}
                onOpenInteraction={setSettings}
                pushState={demoUsers.length === 0 ? pushState : undefined}
                onTogglePush={demoUsers.length === 0 ? () => void handleTogglePush() : undefined}
              />
            </div>
          </div>

          {/* P0 & P1: Smooth animated Organization Selector with contextual management */}
          <OrgSelector
            organizations={organizations}
            activeOrgId={activeOrgId}
            userGlobalRole={user.globalRole}
            onSelect={(id) => {
              setActiveOrgId(id);
              setMobileOpen(false);
            }}
            onCreateClick={() => setModal({ type: 'org_create' })}
            onEditClick={(org) => setModal({ type: 'org_edit', org })}
            onArchiveClick={(org) => setModal({ type: 'org_archive', org })}
          />

          {/* P1: Dedicated Workspace Navigation (Dialogs vs Broadcasts) */}
          <div className="nx-ws-nav" role="tablist" aria-label="Разделы рабочей области">
            <button
              type="button"
              role="tab"
              aria-selected={section === 'dialogs'}
              className={`nx-ws-nav-btn ${section === 'dialogs' ? 'active' : ''}`}
              onClick={() => setSection('dialogs')}
            >
              <MessageSquare size={14} />
              <span>Диалоги</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={section === 'broadcasts'}
              className={`nx-ws-nav-btn ${section === 'broadcasts' ? 'active' : ''}`}
              onClick={() => {
                setSection('broadcasts');
                setMobileOpen(true);
              }}
            >
              <Megaphone size={14} />
              <span>Рассылки</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={section === 'telegram'}
              className={`nx-ws-nav-btn ${section === 'telegram' ? 'active' : ''}`}
              onClick={() => {
                setSection('telegram');
                setMobileOpen(true);
              }}
            >
              <Send size={14} />
              <span>Telegram</span>
            </button>
          </div>

          {section === 'dialogs' && (
            <>
              {demoUsers.length === 0 && !pushBannerDismissed && (pushState === 'prompt' || pushState === 'ios_needs_pwa') && (
                <div className="nx-push-banner" role="region" aria-label="Уведомления о сообщениях">
                  <Bell size={15} style={{ flex: 'none', color: 'var(--signal-amber)' }} />
                  <div className="nx-push-banner-text">
                    {pushState === 'ios_needs_pwa'
                      ? 'Для уведомлений на iPhone: «Поделиться» → «На экран Домой»'
                      : 'Включите уведомления, чтобы видеть сообщения на экране блокировки'}
                  </div>
                  {pushState === 'prompt' && (
                    <button
                      type="button"
                      className="nx-btn nx-btn-primary nx-btn-sm"
                      disabled={pushBusy}
                      onClick={() => void handleTogglePush()}
                    >
                      {pushBusy ? '...' : 'Включить'}
                    </button>
                  )}
                  <button
                    type="button"
                    className="nx-btn nx-btn-ghost nx-btn-icon"
                    style={{ width: 26, height: 26, flex: 'none' }}
                    aria-label="Скрыть предложение уведомлений"
                    onClick={() => {
                      setPushBannerDismissed(true);
                      try {
                        localStorage.setItem('nexus_2_push_banner_dismissed', '1');
                      } catch {
                        // ignore
                      }
                    }}
                  >
                    <X size={13} />
                  </button>
                </div>
              )}

              <div className="nx-search-box">
                <Search size={14} className="nx-search-icon" />
                <input
                  type="search"
                  enterKeyHint="search"
                  className="nx-input nx-input-search"
                  placeholder="Поиск чатов и людей (@username)"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>

              <div className="nx-summary-bar mono">
                <span>Нужно ответить: {summaryCounts.needCount}</span>
                {summaryCounts.overdueCount > 0 && (
                  <span style={{ color: 'var(--signal-red)', fontWeight: 600 }}>
                    Просрочено: {summaryCounts.overdueCount}
                  </span>
                )}
              </div>
            </>
          )}
        </div>

        {section === 'dialogs' && (
          <>
            <div className="nx-tabs">
              {(
                [
                  ['all', 'Все'],
                  ['groups', 'Группы'],
                ] as Array<[ListTab, string]>
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  className={`nx-tab ${tab === k ? 'active' : ''}`}
                  onClick={() => setTab(k)}
                >
                  <span>{label}</span>
                </button>
              ))}
            </div>

            <div className="nx-conv-list">
              {filteredConversations.length === 0 && !searchQuery.trim() ? (
                <div className="nx-empty-state" style={{ padding: '36px 16px', gap: 12 }}>
                  <div style={{ fontSize: 13 }}>
                    {conversations.length ? 'Ничего не найдено по текущему фильтру.' : 'У вас пока нет диалогов.'}
                  </div>
                  <button
                    type="button"
                    className="nx-btn nx-btn-primary nx-btn-sm"
                    onClick={() => setModal({ type: 'new_direct_chat' })}
                  >
                    <MessageSquarePlus size={14} />
                    <span>Найти человека по @username</span>
                  </button>
                </div>
              ) : (
                filteredConversations.map((c) => {
                  const dueChip = c.status === 'open' ? formatDueChip(c.reminderDueAt, nowTick) : null;
                  const need = needsReply(c);
                  const nonReplyTag = c.tags.find((t) => t !== 'Ответить');
                  return (
                    <button
                      key={c.id}
                      type="button"
                      className={`nx-conv-item ${activeConvId === c.id ? 'selected' : ''} ${need ? 'needs-reply' : ''} ${dueChip?.overdue ? 'overdue' : ''}`}
                      onClick={() => {
                        setSection('dialogs');
                        setActiveConvId(c.id);
                        setMobileOpen(true);
                      }}
                    >
                      <UserAvatar
                        initials={getInitials(c.name)}
                        avatarUrl={c.avatarUrl || c.peerAvatarUrl}
                        isGroup={c.isGroup}
                        online={Boolean(c.peerOnline)}
                      />
                      <div className="nx-conv-body">
                        <div className="nx-conv-row1">
                          <span className="nx-conv-name">{c.name}</span>
                          <span className="nx-conv-time">{c.lastActivityLabel}</span>
                        </div>
                        <div className="nx-conv-row2">
                          <span className="nx-conv-preview">
                            {c.lastMessageDirection === 'out' && !c.lastMessageDeleted && c.lastMessagePreview && (
                              <span className="nx-conv-you">
                                {c.channelType === 'direct' || c.isGroup || !c.ownerUserId || c.ownerUserId === user.id
                                  ? 'Вы: '
                                  : `${formatUserDisplayName(c.ownerName) || 'Сотрудник'}: `}
                              </span>
                            )}
                            {normalizeConversationPreview(c.lastMessagePreview) || 'Нет сообщений'}
                          </span>
                          {c.unreadCount > 0 ? (
                            <span className="nx-unread-badge">{c.unreadCount}</span>
                          ) : (
                            c.lastMessageDirection === 'out' &&
                            !c.lastMessageDeleted &&
                            c.lastMessageDeliveryStatus && (
                              <MessageStatusChecks status={c.lastMessageDeliveryStatus} placement="list" />
                            )
                          )}
                        </div>
                        <div className="nx-chips">
                          {dueChip && <span className={`nx-chip ${dueChip.overdue ? 'red' : 'amber'}`}>{dueChip.text}</span>}
                          {need && <span className="nx-chip amber">Ответить</span>}
                          {nonReplyTag && (
                            <span className={`nx-chip ${nonReplyTag === 'Жалоба' || nonReplyTag === 'Возврат' ? 'red' : ''}`}>
                              {nonReplyTag}
                            </span>
                          )}
                          {c.status === 'done' && <span className="nx-chip green">Завершён</span>}
                          {c.pendingTransfer && <span className="nx-chip amber">Передача → {c.pendingTransfer.toUserName}</span>}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}

              {searchQuery.trim() && (
                <div style={{ padding: '10px 10px 14px', borderTop: filteredConversations.length ? '1px solid var(--border)' : 'none' }}>
                  <div className="nx-section-label" style={{ padding: '0 4px 6px' }}>
                    Люди в NEXUS
                  </div>
                  {searchingPeople ? (
                    <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', padding: '8px 4px' }}>
                      Поиск пользователей...
                    </div>
                  ) : globalPeople.length > 0 ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      {globalPeople.map((person) => (
                        <button
                          key={person.id}
                          type="button"
                          className="nx-user-result"
                          onClick={() => void handleOpenDirectFromSearch(person)}
                        >
                          <UserAvatar initials={person.avatarInitials} avatarUrl={person.avatarUrl} online={person.online} />
                          <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                            <div style={{ fontWeight: 600, fontSize: 13.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {person.name}
                            </div>
                            <div className="mono" style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                              {person.username ? `@${person.username}` : 'Пользователь NEXUS'}
                              {person.online ? ' · в сети' : ''}
                            </div>
                          </div>
                          <span className="nx-chip">Написать</span>
                        </button>
                      ))}
                    </div>
                  ) : user.username && searchQuery.trim().replace(/^@/, '').toLowerCase() === user.username.toLowerCase() ? (
                    <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', padding: '8px 4px' }}>
                      Это ваш собственный аккаунт (@{user.username}). Введите @username другого человека.
                    </div>
                  ) : (
                    <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', padding: '8px 4px' }}>
                      Пользователь «{searchQuery.trim()}» не найден.
                    </div>
                  )}
                </div>
              )}
            </div>
          </>
        )}

        {section === 'broadcasts' && (
          <div className="nx-conv-list" style={{ padding: 14 }}>
            <div className="nx-section-label">Модуль рассылок</div>
            <p style={{ fontSize: 12.5, color: 'var(--ink-muted)', marginTop: 4 }}>
              Используйте рабочую область справа для выбора получателей, фильтрации контактов и подтверждённой отправки.
            </p>
            <button type="button" className="nx-btn nx-btn-sm" onClick={() => setSection('dialogs')}>
              ← Вернуться к диалогам
            </button>
          </div>
        )}

        {/* Authenticated User & Role Switcher (desktop footer) */}
        <div className="nx-sidebar-footer">
          <button
            type="button"
            className="nx-user-pill"
            title="Сменить активного сотрудника (демо RBAC и подтверждение передач)"
            onClick={() => setModal({ type: 'switch_user' })}
          >
            <div className="nx-avatar" style={{ width: 30, height: 30, fontSize: 11 }}>
              {formatUserInitials(user.avatarInitials, user.name)}
            </div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: 12.5, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {formatUserDisplayName(user.name, { email: user.email, globalRole: user.globalRole })}
              </div>
              <div className="nx-role-badge">{ROLE_LABELS[user.globalRole] || user.globalRole}</div>
            </div>
            <UserCheck size={14} style={{ color: 'var(--ink-muted)', flex: 'none' }} />
          </button>
        </div>
        {interfacePrefs.resize && <div className="nx-panel-divider nx-panel-divider-left" {...layout.divider('sidebar')} />}
      </aside>

      {/* =====================================================================
          MAIN PANE — Broadcast Workspace OR Conversation Timeline
         ===================================================================== */}
      <main
        className="nx-main"
        onDragEnter={handleChatDragEnter}
        onDragOver={handleChatDragOver}
        onDragLeave={handleChatDragLeave}
        onDrop={handleChatDrop}
      >
        {isDragOverChat && (
          <div className="nx-drop-overlay" data-testid="chat-drop-overlay" aria-live="polite">
            <div className="nx-drop-overlay-box">
              <FileText size={26} />
              <strong>Отпустите файлы, чтобы прикрепить</strong>
              <span className="mono">Фото, видео (до 20 сек) и документы (до 25 МБ)</span>
            </div>
          </div>
        )}
        {inspectorVisible && desktopDock && interfacePrefs.resize &&
          <div className="nx-panel-divider nx-panel-divider-right" {...layout.divider('inspector')} />}
        <div className="nx-mobile-demo-notice"><PublicDemoNotice /></div>
        {section === 'broadcasts' ? (
          <>
            <div className="nx-chat-head" style={{ minHeight: 52 }}>
              <button
                type="button"
                className="nx-btn nx-btn-ghost nx-btn-icon nx-back-btn"
                onClick={() => {
                  setMobileOpen(false);
                  setSection('dialogs');
                }}
                aria-label="Назад"
              >
                <ArrowLeft size={17} />
              </button>
              <span className="mono nx-bc-crumb">
                NEXUS // {activeOrg?.name} // РАССЫЛКИ
              </span>
            </div>
            <BroadcastWorkspace
              organizations={organizations}
              activeOrgId={activeOrgId}
              conversations={conversations}
              broadcasts={broadcasts}
              whatsappStatus={whatsappStatus}
              onSelectOrg={(id) => setActiveOrgId(id)}
              onUploadAttachment={handleUploadAttachment}
              onSendBroadcast={async (payload) => {
                const res = await api.sendBroadcast(activeOrgId, payload);
                setBroadcasts((prev) => [res.broadcast, ...prev]);
                await loadOrgWorkspace(activeOrgId);
                pushToast(`Рассылка выполнена (${res.broadcast.recipientCount} получ., ${res.broadcast.mode === 'dev_simulated' ? 'симуляция' : 'Live'}).`, 'success');
              }}
            />
          </>
        ) : section === 'telegram' ? (
          <>
            <div className="nx-chat-head" style={{ minHeight: 52 }}>
              <button
                type="button"
                className="nx-btn nx-btn-ghost nx-btn-icon nx-back-btn"
                onClick={() => {
                  setMobileOpen(false);
                  setSection('dialogs');
                }}
                aria-label="Назад"
              >
                <ArrowLeft size={17} />
              </button>
              <span className="mono nx-bc-crumb">
                NEXUS // TELEGRAM LIVE BRIDGE
              </span>
            </div>
            <TelegramWorkspace />
          </>
        ) : !activeConv ? (
          <div className="nx-empty-state">
            <div className="nx-logo" style={{ width: 44, height: 44, fontSize: 17, margin: '0 auto' }}>
              NX
            </div>
            <h3>Выберите диалог</h3>
            <p style={{ fontSize: 13, margin: 0 }}>
              Все переписки организации <b>{activeOrg?.name}</b> в едином терминале. Янтарная полоска слева отмечает
              диалоги, требующие ответа.
            </p>
            <div className="mono" style={{ marginTop: 14, fontSize: 11, color: 'var(--ink-muted)' }}>
              {whatsappStatus?.mode === 'live' ? 'WHATSAPP CLOUD API: LIVE' : 'WHATSAPP: ЛОКАЛЬНЫЙ РЕЖИМ (СИМУЛЯЦИЯ)'}
            </div>
          </div>
        ) : (
          <>
            {/* Chat Header */}
            <header className="nx-chat-head">
              <button
                type="button"
                className="nx-btn nx-btn-ghost nx-btn-icon nx-back-btn"
                onClick={() => {
                  setMobileOpen(false);
                  setInspectorOpen(false);
                  setOpenPop(null);
                  setContextMenu(null);
                }}
                aria-label="К списку диалогов"
              >
                <ArrowLeft size={18} />
              </button>

              <div
                className={activeConv.channelType === 'group' ? 'nx-group-head-clickable' : undefined}
                style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 }}
                onClick={activeConv.channelType === 'group' ? () => setModal({ type: 'group_manage' }) : undefined}
                role={activeConv.channelType === 'group' ? 'button' : undefined}
                title={activeConv.channelType === 'group' ? 'Открыть настройки группы' : undefined}
              >
                <UserAvatar
                  initials={getInitials(activeConv.name)}
                  avatarUrl={activeConv.avatarUrl || activeConv.peerAvatarUrl}
                  isGroup={activeConv.isGroup}
                  online={Boolean(activeConv.peerOnline)}
                />

                <div className="nx-chat-who">
                  <div className="nx-chat-title-row">
                    <span className="nx-chat-title">{activeConv.name}</span>
                    {activeConv.status === 'done' && <span className="nx-chip green">Завершён</span>}
                  </div>
                  <div className="nx-chat-sub">
                    {typingByConv[activeConv.id] && typingByConv[activeConv.id].until > nowTick ? (
                      <span className="nx-typing-label">
                        {activeConv.channelType === 'group'
                          ? `${typingByConv[activeConv.id].userName} печатает...`
                          : 'печатает...'}
                      </span>
                    ) : activeConv.channelType === 'direct' ? (
                      [activeConv.peerOnline ? 'в сети' : 'не в сети', activeConv.peerUsername ? `@${activeConv.peerUsername}` : '']
                        .filter(Boolean)
                        .join(' · ')
                    ) : activeConv.channelType === 'group' ? (
                      [
                        `Участников: ${activeConv.memberCount}`,
                        typeof activeConv.onlineCount === 'number' && activeConv.onlineCount > 0
                          ? `в сети: ${activeConv.onlineCount}`
                          : '',
                        activeConv.description || '',
                      ]
                        .filter(Boolean)
                        .join(' · ')
                    ) : (
                      [
                        activeConv.kind,
                        activeConv.phone,
                        activeConv.isGroup ? `Участников: ${activeConv.memberCount}` : '',
                        `Ответственный: ${activeConv.ownerName}`,
                      ]
                        .filter(Boolean)
                        .join(' · ')
                    )}
                  </div>
                </div>
              </div>

              <div className="nx-head-actions">
                {activeConv.channelType === 'group' && (
                  <button
                    type="button"
                    className="nx-btn nx-btn-icon"
                    aria-label="Участники группы"
                    title="Участники группы"
                    onClick={() => setModal({ type: 'group_manage' })}
                  >
                    <Users size={16} />
                  </button>
                )}
                <button type="button" className={`nx-btn nx-btn-icon ${inspectorVisible ? 'active' : ''}`}
                  aria-label="Панель контакта" aria-controls="nx-contact-inspector" aria-expanded={inspectorVisible}
                  title="Панель контакта" onClick={() => setInspectorOpen(!inspectorVisible)}><PanelRight size={16} /></button>
                {activeConv.status === 'open' && (
                  <button type="button" className="nx-btn nx-btn-primary nx-btn-sm nx-finish-chat" onClick={handleCompleteConversation}
                    aria-label="Завершить диалог" title="Завершить диалог">
                    <CheckCircle2 size={14} />
                    <span>Завершить диалог</span>
                  </button>
                )}

                <div style={{ position: 'relative' }} data-pop-root="true">
                  <button
                    type="button"
                    className={`nx-btn nx-btn-icon ${openPop === 'actions' ? 'active' : ''}`}
                    title="Действия по диалогу"
                    aria-label="Действия по диалогу"
                    onClick={() => setOpenPop(openPop === 'actions' ? null : 'actions')}
                  >
                    <MoreHorizontal size={17} />
                  </button>

                  {openPop === 'actions' && (
                    <div className="nx-popover nx-actions-pop">
                      <div>
                        <div className="nx-section-label">Метки</div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                          {labels.map((lbl) => {
                            const on = activeConv.tags.includes(lbl.name);
                            return (
                              <button
                                key={lbl.id}
                                type="button"
                                className={`nx-btn nx-btn-sm ${on ? 'nx-btn-primary' : ''}`}
                                onClick={() => void handleToggleTag(lbl.name)}
                              >
                                {lbl.name}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div>
                        <div className="nx-section-label">Передать коллеге (подтверждение 15 сек)</div>
                        <select
                          className="nx-input"
                          value=""
                          disabled={Boolean(pendingTransfer)}
                          onChange={(e) => {
                            if (e.target.value) void handleRequestTransfer(e.target.value);
                          }}
                        >
                          <option value="">
                            {pendingTransfer ? `Ожидает подтверждения (${pendingTransfer.toUserName})...` : 'Выберите сотрудника...'}
                          </option>
                          {orgMembers
                            .filter((m) => m.userId !== activeConv.ownerUserId)
                            .map((m) => (
                              <option key={m.userId} value={m.userId}>
                                {m.name} ({ROLE_LABELS[m.role] || m.role})
                              </option>
                            ))}
                        </select>
                        <button
                          type="button"
                          className="nx-menu-item"
                          style={{ marginTop: 4 }}
                          onClick={() => {
                            setOpenPop(null);
                            setModal({ type: 'transfer_audit' });
                          }}
                        >
                          <span className="nx-menu-item-left">
                            <History size={14} />
                            <span>История передач ({transferAudit.length})</span>
                          </span>
                        </button>
                      </div>

                      <div>
                        <div className="nx-section-label">Напоминание</div>
                        {activeConv.reminderDueAt ? (
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                            <span className="nx-chip amber">{formatDueChip(activeConv.reminderDueAt, nowTick)?.text}</span>
                            <button type="button" className="nx-btn nx-btn-sm" onClick={() => void handleSetReminder(null)}>
                              Снять
                            </button>
                          </div>
                        ) : (
                          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                            <button type="button" className="nx-btn nx-btn-sm" onClick={() => void handleSetReminder(600)}>
                              +10 мин
                            </button>
                            <button type="button" className="nx-btn nx-btn-sm" onClick={() => void handleSetReminder(1200)}>
                              +20 мин
                            </button>
                            <button type="button" className="nx-btn nx-btn-sm" onClick={() => void handleSetReminder(3600)}>
                              +1 час
                            </button>
                          </div>
                        )}
                      </div>

                      <div>
                        <div className="nx-section-label">Контакт и отладка</div>
                        <button
                          type="button"
                          className="nx-menu-item"
                          onClick={() => {
                            setOpenPop(null);
                            setModal({ type: 'rename_contact' });
                          }}
                        >
                          Переименовать контакт
                        </button>
                        <button
                          type="button"
                          className="nx-menu-item"
                          onClick={() => {
                            setOpenPop(null);
                            setModal({ type: 'edit_phone' });
                          }}
                        >
                          Изменить телефон
                        </button>
                        <button
                          type="button"
                          className="nx-menu-item"
                          onClick={() => {
                            setOpenPop(null);
                            setModal({ type: 'custom_kind' });
                          }}
                        >
                          Роль контакта ({activeConv.kind || 'не указано'})
                        </button>
                        <button
                          type="button"
                          className="nx-menu-item"
                          onClick={() => {
                            setOpenPop(null);
                            setModal({ type: 'incoming_sim' });
                          }}
                        >
                          Симулировать входящее сообщение
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </header>

            {/* Active Tags & SLA Strip */}
            {(activeConv.tags.length > 0 || activeConv.reminderDueAt) && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  flexWrap: 'wrap',
                  padding: '6px 16px',
                  borderBottom: '1px solid var(--border)',
                  background: 'var(--bg-elevated)',
                }}
              >
                {activeConv.tags.map((t) => (
                  <span key={t} className={`nx-chip ${t === 'Ответить' ? 'amber' : t === 'Жалоба' || t === 'Возврат' ? 'red' : ''}`}>
                    {t}
                  </span>
                ))}
                {activeConv.status === 'open' && activeConv.reminderDueAt && (
                  <span className={`nx-chip ${formatDueChip(activeConv.reminderDueAt, nowTick)?.overdue ? 'red' : 'amber'}`}>
                    <Clock size={11} />
                    <span>{formatDueChip(activeConv.reminderDueAt, nowTick)?.text}</span>
                  </span>
                )}
              </div>
            )}

            {/* Authoritative 15-second Transfer Confirmation Banner */}
            {pendingTransfer && pendingTransfer.status === 'pending' && (
              <div className="nx-transfer-banner" role="status" aria-live="polite">
                <div className="nx-transfer-info">
                  <ArrowRightLeft size={15} style={{ flex: 'none', color: 'var(--signal-amber)' }} />
                  <span>
                    Передача диалога: <b>{pendingTransfer.fromUserName}</b> → <b>{pendingTransfer.toUserName}</b>.
                    Ответственность изменится только после подтверждения.
                  </span>
                  <span className="nx-transfer-timer">{transferSecondsLeft}с</span>
                </div>
                <div style={{ display: 'flex', gap: 6, flex: 'none' }}>
                  {canAcceptTransfer && (
                    <button type="button" className="nx-btn nx-btn-green nx-btn-sm" onClick={handleAcceptTransfer}>
                      <Check size={13} />
                      <span>Принять</span>
                    </button>
                  )}
                  <button type="button" className="nx-btn nx-btn-danger nx-btn-sm" onClick={handleRejectTransfer}>
                    <X size={13} />
                    <span>Отклонить</span>
                  </button>
                </div>
              </div>
            )}

            {/* Pinned Message Banner (supports text, image, document, and VIDEO thumbnail + icon + duration!) */}
            {pinnedMessage && (
              <div className="nx-pin-banner">
                <button
                  type="button"
                  className="nx-pin-banner-btn"
                  onClick={handleJumpToPinned}
                  title="Перейти к закреплённому сообщению"
                >
                  {pinnedMessage.attachment?.kind === 'video' ? (
                    <div className="nx-pin-thumb">
                      {pinnedMessage.attachment.thumbnailUrl ? (
                        <img
                          src={pinnedMessage.attachment.thumbnailUrl}
                          alt="Превью видео"
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                        />
                      ) : (
                        <Film size={15} />
                      )}
                    </div>
                  ) : pinnedMessage.attachment?.kind === 'image' ? (
                    <img src={resolveAssetUrl(pinnedMessage.attachment.url)} alt="Превью" className="nx-pin-thumb" />
                  ) : (
                    <div className="nx-pin-thumb">
                      <Pin size={13} />
                    </div>
                  )}

                  <div className="nx-pin-meta">
                    <span className="nx-pin-label">
                      <Pin size={11} />
                      <span>Закреплено</span>
                      {pinnedMessage.attachment?.kind === 'video' && (
                        <>
                          <Film size={11} />
                          <span>Видео · {formatDurationShort(pinnedMessage.attachment.durationSeconds)}</span>
                        </>
                      )}
                    </span>
                    <span className="nx-pin-text">
                      {pinnedMessage.text ||
                        (pinnedMessage.attachment?.kind === 'video'
                          ? `Видеовложение: ${pinnedMessage.attachment.fileName}`
                          : pinnedMessage.attachment?.fileName || (pinnedMessage.stickerUrl ? 'Стикер' : 'Медиа'))}
                    </span>
                  </div>
                </button>
                <button
                  type="button"
                  className="nx-btn nx-btn-ghost nx-btn-sm"
                  onClick={() => void handlePinMessage(null)}
                  title="Открепить сообщение"
                >
                  <PinOff size={13} />
                  <span>Открепить</span>
                </button>
              </div>
            )}

            {/* Messages Timeline */}
            <div className="nx-messages" onScroll={() => { if (contextMenu) setContextMenu(null); }}>
              {(() => {
                const visibleMessages = messages.filter((message) => message.conversationId === activeConvId);
                const isGroupChat = Boolean(activeConv.isGroup || activeConv.channelType === 'group');
                const isPeerChat = activeConv.channelType === 'direct' || isGroupChat;
                const resolveDirection = (msg: Message): Message['direction'] => {
                  if (msg.direction === 'sys') return 'sys';
                  if (isPeerChat && msg.senderUserId) {
                    return msg.senderUserId === user.id ? 'out' : 'in';
                  }
                  return msg.direction;
                };
                const resolveSenderKey = (msg: Message): string =>
                  msg.senderUserId || msg.senderName || activeConv.name || 'member';

                return visibleMessages.map((m, idx) => {
                  const resolvedDirection = resolveDirection(m);
                  if (resolvedDirection === 'sys') {
                    return (
                      <div key={m.id} id={`msg-${m.id}`} className="nx-msg-row sys">
                        <div className={`nx-sys-pill ${m.systemType === 'transfer' ? 'transfer' : ''}`}>
                          {m.systemType === 'transfer' && <ArrowRightLeft size={12} />}
                          <span>{m.text}</span>
                        </div>
                      </div>
                    );
                  }

                  const isCircleAtt = isCircleAttachment(m.attachment);
                  const resolvedVideoNote = resolveMessageVideoNote(m);
                  const isStickerOnly = Boolean(
                    (m.stickerUrl || resolvedVideoNote) &&
                      !m.text &&
                      (!m.attachment || isCircleAtt) &&
                      !m.deletedAt
                  );
                  const isDeleted = Boolean(m.deletedAt);
                  const isIncomingGroupMsg = isGroupChat && resolvedDirection === 'in';
                  const isColleagueOutMsg =
                    !isPeerChat &&
                    resolvedDirection === 'out' &&
                    Boolean(m.senderUserId) &&
                    m.senderUserId !== user.id;
                  const senderMember = m.senderUserId
                    ? orgMembers.find((om) => om.userId === m.senderUserId)
                    : undefined;
                  const rawSenderName = m.senderName || senderMember?.name || (isIncomingGroupMsg ? activeConv.name : '');
                  const resolvedSenderName = formatUserDisplayName(rawSenderName);
                  const resolvedSenderAvatar = m.senderAvatarUrl ?? null;
                  const resolvedSenderInitials =
                    formatUserInitials(
                      m.senderInitials || senderMember?.avatarInitials || getInitials(resolvedSenderName || 'УЧ'),
                      rawSenderName
                    );
                  const senderKey = resolveSenderKey(m);
                  const prevMsg = idx > 0 ? visibleMessages[idx - 1] : null;
                  const nextMsg = idx < visibleMessages.length - 1 ? visibleMessages[idx + 1] : null;
                  const prevSameSender =
                    (isIncomingGroupMsg || isColleagueOutMsg) &&
                    Boolean(prevMsg) &&
                    resolveDirection(prevMsg!) === resolvedDirection &&
                    resolveSenderKey(prevMsg!) === senderKey;
                  const nextSameSender =
                    isIncomingGroupMsg &&
                    Boolean(nextMsg) &&
                    resolveDirection(nextMsg!) === 'in' &&
                    resolveSenderKey(nextMsg!) === senderKey;
                  const showSenderName = (isIncomingGroupMsg || isColleagueOutMsg) && Boolean(resolvedSenderName) && !prevSameSender;
                  const showSenderAvatar = isIncomingGroupMsg && !nextSameSender;

                  const isSelected = selectedMsgIds.includes(m.id);

                  return (
                    <div
                      key={m.id}
                      id={`msg-${m.id}`}
                      className={`nx-msg-row ${resolvedDirection} ${prevSameSender ? 'same-sender' : ''} ${highlightedMsgId === m.id ? 'highlighted' : ''} ${isSelectionMode && !isDeleted ? 'is-selectable' : ''} ${isSelected ? 'is-selected' : ''}`}
                      onClick={(event) => {
                        if (!isSelectionMode || isDeleted) return;
                        event.preventDefault();
                        event.stopPropagation();
                        toggleSelectMessage(m.id);
                      }}
                    >
                      {isSelectionMode && !isDeleted && (
                        <button
                          type="button"
                          className={`nx-msg-select-check ${isSelected ? 'checked' : ''}`}
                          aria-label={isSelected ? 'Снять выделение с сообщения' : 'Выбрать сообщение'}
                          aria-pressed={isSelected}
                          onClick={(event) => {
                            event.stopPropagation();
                            toggleSelectMessage(m.id);
                          }}
                        >
                          {isSelected && <Check size={12} strokeWidth={3} />}
                        </button>
                      )}
                      <div className={isIncomingGroupMsg ? 'nx-group-msg-wrap' : 'nx-msg-bubble-slot'}>
                        {isIncomingGroupMsg &&
                          (showSenderAvatar ? (
                            <div className="nx-group-msg-avatar" title={resolvedSenderName || undefined}>
                              <UserAvatar
                                initials={resolvedSenderInitials}
                                avatarUrl={resolvedSenderAvatar}
                                size={30}
                                fontSize={10.5}
                              />
                            </div>
                          ) : (
                            <div className="nx-group-msg-avatar nx-group-msg-avatar-spacer" aria-hidden="true" />
                          ))}
                        <div
                          className={`nx-bubble ${isStickerOnly ? 'sticker-bubble' : ''} ${isColleagueOutMsg ? 'nx-bubble-colleague' : ''}`}
                          data-context-open={contextMenu?.message.id === m.id ? 'true' : undefined}
                          onContextMenu={(event) => {
                            if (isDeleted) return;
                            event.preventDefault();
                            clearLongPress();
                            setContextMenu({ message: m, x: event.clientX, y: event.clientY });
                          }}
                          onPointerDown={(event) => {
                            messagePointer.current = event.pointerType;
                            if (event.pointerType === 'touch' && !isDeleted) {
                              clearLongPress();
                              const sx = event.clientX;
                              const sy = event.clientY;
                              longPressOriginRef.current = { x: sx, y: sy };
                              longPressTimerRef.current = window.setTimeout(() => {
                                longPressTimerRef.current = null;
                                if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
                                  navigator.vibrate(12);
                                }
                                setContextMenu({ message: m, x: sx, y: sy });
                              }, 420);
                            }
                          }}
                          onPointerMove={(event) => {
                            const origin = longPressOriginRef.current;
                            if (!origin) return;
                            if (Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > 8) {
                              clearLongPress();
                            }
                          }}
                          onPointerUp={clearLongPress}
                          onPointerCancel={clearLongPress}
                          onMouseDown={(event) => { if (event.detail === 2 && canDoubleReact(event.target)) event.preventDefault(); }}
                          onDoubleClick={(event) => { if (!isDeleted && !isSelectionMode && canDoubleReact(event.target)) void reactToMessage(m, reactionPrefs.defaultEmoji, false); }}
                          onKeyDown={(event) => {
                            if (!isDeleted && (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))) {
                              event.preventDefault();
                              const rect = event.currentTarget.getBoundingClientRect();
                              setContextMenu({ message: m, x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
                            }
                          }}
                        >
                        {showSenderName && (
                          <div className={`nx-msg-sender-name ${isColleagueOutMsg ? 'nx-colleague-sender' : `nx-sender-tone-${getSenderToneIndex(senderKey)}`}`}>
                            {isColleagueOutMsg ? `Сотрудник · ${resolvedSenderName}` : resolvedSenderName}
                          </div>
                        )}

                      {isDeleted ? (
                        <div className="nx-msg-deleted">Сообщение удалено</div>
                      ) : (
                        <>
                          {m.replyTo && (
                            <button
                              type="button"
                              className="nx-reply-quote"
                              data-no-double-reaction
                              onClick={() => jumpToMessage(m.replyTo!.id)}
                            >
                              <span className="nx-reply-quote-author">{m.replyTo.senderName}</span>
                              <span className="nx-reply-quote-text">{m.replyTo.text}</span>
                            </button>
                          )}

                          {m.forwarded && (
                            <div className="nx-msg-fwd">
                              <Forward size={11} />
                              <span>Переслано</span>
                            </div>
                          )}

                          {resolvedVideoNote && (
                            <VideoNotePlayer
                              url={resolvedVideoNote.url}
                              durationSeconds={resolvedVideoNote.durationSeconds}
                              sending={m.id.startsWith('temp_')}
                            />
                          )}

                          {m.stickerUrl &&
                            (m.stickerMimeType?.startsWith('video/') || m.stickerUrl.startsWith('data:video/') || m.stickerUrl.endsWith('.webm') || stickers.find((s) => s.id === m.stickerId)?.mimeType.startsWith('video/') ? (
                              <video
                                src={resolveAssetUrl(m.stickerUrl)}
                                className="nx-sticker-img"
                                autoPlay
                                loop
                                muted
                                playsInline
                              />
                            ) : (
                              <img src={resolveAssetUrl(m.stickerUrl)} alt="Стикер" className="nx-sticker-img" />
                            ))}

                          {m.attachment?.kind === 'image' && (
                            <img
                              src={resolveAssetUrl(m.attachment.url)}
                              alt={m.attachment.fileName}
                              className="nx-media-img"
                              data-no-double-reaction
                              onClick={() => setViewerMedia(m.attachment!)}
                            />
                          )}

                          {m.attachment?.kind === 'video' && !isCircleAtt && (
                            <VideoMessagePlayer
                              src={m.attachment.url}
                              fileName={m.attachment.fileName}
                              initialDuration={m.attachment.durationSeconds}
                            />
                          )}

                          {m.attachment?.kind === 'document' && !isCircleAtt && (
                            <div className="nx-doc-card" data-no-double-reaction>
                              <FileText size={18} style={{ flex: 'none' }} />
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <div style={{ fontSize: 13, fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                  {m.attachment.fileName}
                                </div>
                                <div className="mono" style={{ fontSize: 11, opacity: 0.72 }}>
                                  {Math.max(1, Math.round(m.attachment.sizeBytes / 1024))} КБ
                                </div>
                              </div>
                              <a
                                href={resolveDownloadUrl(m.attachment.url)}
                                download={m.attachment.fileName}
                                className="nx-btn nx-btn-sm"
                                style={{ textDecoration: 'none', color: 'var(--ink)' }}
                              >
                                <Download size={13} />
                              </a>
                            </div>
                          )}

                          {m.voice && (
                            <VoiceMessagePlayer url={m.voice.url} durationSeconds={m.voice.durationSeconds} />
                          )}

                          {m.text && <div className="nx-msg-text">{m.text}</div>}
                        </>
                      )}

                      <div className="nx-msg-footer">
                        {!isDeleted && (
                          <ReactionChips
                            reactions={m.reactions || []}
                            currentId={user.id}
                            names={reactorNames}
                            onSelect={(emoji) => void reactToMessage(m, emoji)}
                          />
                        )}
                        <span className="nx-msg-footer-right">
                          <span className="nx-msg-meta">
                            {m.pinned && <Pin size={10} />}
                            {m.editedAt && !isDeleted && <span>изм.</span>}
                            {resolvedDirection === 'out' && m.deliveryStatus === 'local_simulated' && <span>локально</span>}
                            <span>{m.timeLabel}</span>
                          </span>
                          {resolvedDirection === 'out' && !isDeleted && (isPeerChat || m.deliveryStatus) && (
                            <MessageStatusChecks status={m.deliveryStatus} placement="bubble" />
                          )}
                        </span>
                      </div>
                    </div>
                    </div>
                  </div>
                  );
                });
              })()}
              <div ref={messagesEndRef} />
            </div>

            {/* ================================================================
                P0 CRITICAL FIX: Completed Conversation Bar vs Active Composer
               ================================================================ */}
            <div className="nx-composer-shell" data-pop-root="true">
              {isSelectionMode ? (
                <div className="nx-selection-bar" data-testid="message-selection-bar">
                  <div className="nx-selection-count">
                    <CheckCircle2 size={16} style={{ color: 'var(--signal-green)', flex: 'none' }} />
                    <span>Выбрано: <b>{selectedMsgIds.length}</b></span>
                  </div>
                  <div className="nx-selection-actions">
                    <button type="button" className="nx-btn nx-btn-sm" onClick={handleBulkCopySelected}>
                      <Copy size={13} />
                      <span>Копировать</span>
                    </button>
                    <button
                      type="button"
                      className="nx-btn nx-btn-sm"
                      onClick={() => {
                        const selectedSet = new Set(selectedMsgIds);
                        const list = messages.filter((m) => selectedSet.has(m.id) && !m.deletedAt);
                        if (list.length > 0) setModal({ type: 'forward', messages: list });
                      }}
                    >
                      <Forward size={13} />
                      <span>Переслать</span>
                    </button>
                    <button type="button" className="nx-btn nx-btn-sm" onClick={() => void handleBulkDeleteSelected()}>
                      <Trash2 size={13} />
                      <span>Удалить</span>
                    </button>
                    <button type="button" className="nx-btn nx-btn-ghost nx-btn-sm" onClick={clearSelection}>
                      <X size={13} />
                      <span>Отмена</span>
                    </button>
                  </div>
                </div>
              ) : activeConv.status === 'done' ? (
                <div className="nx-completed-bar" data-testid="completed-conversation-panel">
                  <div className="nx-completed-text">
                    <CheckCircle2 size={16} style={{ color: 'var(--signal-green)', flex: 'none' }} />
                    <span>Диалог завершён. На «Спасибо» отвечать не нужно.</span>
                  </div>
                  <button type="button" className="nx-btn nx-btn-primary nx-btn-sm" onClick={handleReopenConversation}>
                    <RotateCcw size={13} />
                    <span>Открыть снова</span>
                  </button>
                </div>
              ) : (
                <>
                  {/* Pre-send Attachment Preview Tray (single or multiple queued files) */}
                  {pendingAttachments.length > 0 && (
                    <div className="nx-attach-queue" data-testid="pending-attachments-tray">
                      <div className="nx-attach-queue-items">
                        {pendingAttachments.map((att) => (
                          <div key={att.id} className="nx-attach-queue-chip">
                            {att.kind === 'image' ? (
                              <img src={resolveAssetUrl(att.url)} alt={att.fileName} className="nx-attach-thumb" />
                            ) : att.kind === 'video' ? (
                              <div className="nx-attach-thumb">
                                {att.thumbnailUrl ? (
                                  <img
                                    src={att.thumbnailUrl}
                                    alt="Превью видео"
                                    style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 5 }}
                                  />
                                ) : (
                                  <Film size={18} />
                                )}
                              </div>
                            ) : (
                              <div className="nx-attach-thumb">
                                <FileText size={18} />
                              </div>
                            )}
                            <div className="nx-attach-queue-meta">
                              <div className="nx-attach-queue-name" title={att.fileName}>
                                {att.fileName}
                              </div>
                              <div className="mono nx-attach-queue-sub">
                                {att.kind === 'video'
                                  ? `Видео · ${formatDurationShort(att.durationSeconds)} · `
                                  : att.kind === 'image'
                                    ? 'Фото · '
                                    : 'Документ · '}
                                {formatFileSize(att.sizeBytes)}
                              </div>
                            </div>
                            <button
                              type="button"
                              className="nx-btn nx-btn-ghost nx-btn-icon"
                              style={{ width: 26, height: 26 }}
                              onClick={() => setPendingAttachments((prev) => prev.filter((item) => item.id !== att.id))}
                              aria-label={`Убрать ${att.fileName}`}
                            >
                              <X size={14} />
                            </button>
                          </div>
                        ))}
                      </div>
                      {pendingAttachments.length > 1 && (
                        <button
                          type="button"
                          className="nx-btn nx-btn-ghost nx-btn-sm"
                          onClick={() => setPendingAttachments([])}
                        >
                          Убрать все ({pendingAttachments.length})
                        </button>
                      )}
                    </div>
                  )}

                  {/* Unified Emoji & Sticker Picker Popover */}
                  {openPop === 'picker' && (
                    <EmojiStickerPicker
                      emojiPrefs={emojiPrefs}
                      packs={stickerPacks}
                      stickers={stickers}
                      stickerState={stickerState}
                      currentUserId={user.id}
                      onSelectEmoji={handleInsertEmoji}
                      onToggleFavoriteEmoji={handleToggleFavoriteEmoji}
                      onChangeSkinTone={handleChangeSkinTone}
                      onSendSticker={handleSendSticker}
                      onToggleFavoriteSticker={async (id) => {
                        const res = await api.toggleFavoriteSticker(id);
                        setStickerState(res.userState);
                      }}
                      onDeleteSticker={async (id) => {
                        await api.deleteSticker(id);
                        await loadStickers();
                      }}
                      onCreatePack={async (name) => {
                        await api.createStickerPack(name);
                        await loadStickers();
                      }}
                      onRenamePack={async (packId, name) => {
                        await api.renameStickerPack(packId, name);
                        await loadStickers();
                      }}
                      onDeletePack={async (packId) => {
                        await api.deleteStickerPack(packId);
                        await loadStickers();
                      }}
                      onOpenCreateSticker={() => {
                        setOpenPop(null);
                        setModal({ type: 'create_sticker' });
                      }}
                      onOpenImportWhatsApp={() => {
                        setOpenPop(null);
                        setModal({ type: 'import_wa_stickers' });
                      }}
                      onClose={() => setOpenPop(null)}
                    />
                  )}

                  {/* Quick Replies Popover */}
                  {openPop === 'quick' && (
                    <div className="nx-popover nx-quick-pop">
                      <div className="nx-section-label">Быстрые фразы</div>
                      {quickReplies.length === 0 ? (
                        <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', padding: '6px 4px' }}>
                          Пока нет быстрых фраз.
                        </div>
                      ) : (
                        quickReplies.map((qr) => (
                          <button
                            key={qr.id}
                            type="button"
                            className="nx-menu-item"
                            onClick={() => {
                              setDraft((prev) => (prev ? `${prev} ${qr.text}` : qr.text));
                              setOpenPop(null);
                              textareaRef.current?.focus();
                            }}
                          >
                            <span style={{ fontSize: 12.5 }}>{qr.text}</span>
                          </button>
                        ))
                      )}
                      <div className="nx-dropdown-footer" style={{ marginTop: 4 }}>
                        <button
                          type="button"
                          className="nx-menu-item"
                          style={{ fontWeight: 600 }}
                          onClick={() => {
                            setOpenPop(null);
                            setModal({ type: 'quick_replies' });
                          }}
                        >
                          Изменить фразы
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Reply or Edit Context Strip */}
                  {(replyToMsg || editingMsg) && (
                    <div className="nx-reply-bar">
                      {editingMsg ? <Pencil size={14} style={{ color: 'var(--signal-amber)', flex: 'none' }} /> : <Reply size={14} style={{ color: 'var(--signal-amber)', flex: 'none' }} />}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 11.5, fontWeight: 600 }}>
                          {editingMsg ? 'Редактирование сообщения' : `Ответ для ${replyToMsg?.senderName || activeConv.name}`}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--ink-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {editingMsg
                            ? editingMsg.text
                            : replyToMsg?.text || (replyToMsg?.voice ? 'Голосовое сообщение' : replyToMsg?.stickerUrl ? 'Стикер' : replyToMsg?.attachment?.fileName || 'Вложение')}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="nx-btn nx-btn-ghost nx-btn-icon"
                        style={{ width: 26, height: 26 }}
                        aria-label="Отменить"
                        onClick={() => {
                          if (editingMsg) setDraft('');
                          setEditingMsg(null);
                          setReplyToMsg(null);
                        }}
                      >
                        <X size={14} />
                      </button>
                    </div>
                  )}

                  {/* Active Message Composer */}
                  <div className="nx-composer" data-testid="active-message-composer">
                    <button
                      type="button"
                      className={`nx-btn nx-btn-ghost nx-btn-icon ${openPop === 'picker' ? 'active' : ''}`}
                      title="Эмодзи и стикеры"
                      aria-label="Открыть эмодзи и стикеры"
                      onClick={() => setOpenPop(openPop === 'picker' ? null : 'picker')}
                    >
                      <Smile size={18} />
                    </button>

                    <AttachmentMenu
                      open={openPop === 'attachment'}
                      disabled={uploadingMedia || sendingMsg}
                      initialCaption={draft}
                      recentChatMedia={conversationMedia}
                      onOpenChange={setAttachmentOpen}
                      onFiles={(files) => void handleUploadMultipleFiles(files)}
                      onSendMobileBatch={handleSendMobileBatch}
                      onAttachExistingMedia={(media) => {
                        setPendingAttachments((prev) => (prev.some((p) => p.id === media.id) ? prev : [...prev, media]));
                      }}
                    />

                    <button
                      type="button"
                      className={`nx-btn nx-btn-ghost nx-btn-sm nx-composer-quick-btn ${openPop === 'quick' ? 'active' : ''}`}
                      title="Быстрые фразы"
                      aria-label="Фразы"
                      onClick={() => setOpenPop(openPop === 'quick' ? null : 'quick')}
                    >
                      <Zap size={16} />
                      <span className="nx-composer-btn-label">Фразы</span>
                    </button>

                    <textarea
                      ref={textareaRef}
                      className="nx-composer-input"
                      enterKeyHint="send"
                      rows={1}
                      placeholder={uploadingMedia ? 'Загрузка вложения...' : 'Написать сообщение...'}
                      value={draft}
                      onChange={(e) => {
                        setDraft(e.target.value);
                        e.target.style.height = 'auto';
                        e.target.style.height = `${Math.min(e.target.scrollHeight, 128)}px`;
                        if (activeConv && e.target.value.trim()) {
                          const now = Date.now();
                          if (now - lastTypingSentRef.current > 2200) {
                            lastTypingSentRef.current = now;
                            sendRealtimeTyping(activeConv.id);
                          }
                        }
                      }}
                      onPaste={handlePaste}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          void handleSendMessage();
                        }
                      }}
                    />

                    {!editingMsg && (
                      <>
                        <button
                          type="button"
                          className="nx-btn nx-btn-ghost nx-btn-icon"
                          disabled={sendingMsg || uploadingMedia}
                          onClick={() => setModal({ type: 'record_video_note' })}
                          title="Записать видеокружок (до 60 сек)"
                          aria-label="Записать видеокружок"
                        >
                          <Video size={17} />
                        </button>
                        <VoiceRecorderButton
                          disabled={sendingMsg || uploadingMedia}
                          onRecorded={handleSendVoiceMessage}
                          onError={(msg) => pushToast(msg, 'amber')}
                        />
                      </>
                    )}

                    <button
                      type="button"
                      className="nx-btn nx-btn-primary nx-composer-send-btn"
                      title={editingMsg ? 'Сохранить' : 'Отправить'}
                      aria-label={editingMsg ? 'Сохранить' : 'Отправить'}
                      disabled={sendingMsg || uploadingMedia || (!draft.trim() && pendingAttachments.length === 0)}
                      onClick={() => void handleSendMessage()}
                    >
                      <Send size={15} />
                      <span className="nx-composer-btn-label">{editingMsg ? 'Сохранить' : 'Отправить'}</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </>
        )}
        {activeConv && section === 'dialogs' && gestureEnabled && !inspectorVisible &&
          <div className="nx-inspector-gesture nx-inspector-gesture-open" aria-hidden="true" {...layout.gesture} />}
      </main>

      {/* Mobile Bottom Tab Bar (visible on mobile list & broadcasts, hidden inside open chat and on desktop >= 821px) */}
      <nav className="nx-mobile-tabbar" aria-label="Мобильная навигация" data-testid="mobile-bottom-nav">
        <button
          type="button"
          className={`nx-mobile-tabbar-btn ${section === 'dialogs' ? 'active' : ''}`}
          aria-current={section === 'dialogs' ? 'page' : undefined}
          onClick={() => {
            setSection('dialogs');
            setMobileOpen(false);
          }}
        >
          <span className="nx-mobile-tabbar-icon">
            <MessageSquare size={19} />
            {summaryCounts.needCount > 0 && (
              <span className="nx-mobile-tabbar-badge mono">{summaryCounts.needCount}</span>
            )}
          </span>
          <span>Диалоги</span>
        </button>
        <button
          type="button"
          className={`nx-mobile-tabbar-btn ${section === 'broadcasts' ? 'active' : ''}`}
          aria-current={section === 'broadcasts' ? 'page' : undefined}
          onClick={() => {
            setSection('broadcasts');
            setMobileOpen(true);
          }}
        >
          <span className="nx-mobile-tabbar-icon">
            <Megaphone size={19} />
          </span>
          <span>Рассылки</span>
        </button>
        <button
          type="button"
          className={`nx-mobile-tabbar-btn ${section === 'telegram' ? 'active' : ''}`}
          aria-current={section === 'telegram' ? 'page' : undefined}
          onClick={() => {
            setSection('telegram');
            setMobileOpen(true);
          }}
        >
          <span className="nx-mobile-tabbar-icon">
            <Send size={19} />
          </span>
          <span>Telegram</span>
        </button>
        <button
          type="button"
          className="nx-mobile-tabbar-btn"
          onClick={openHelpPage}
        >
          <span className="nx-mobile-tabbar-icon">
            <BookOpen size={19} />
          </span>
          <span>Справки</span>
        </button>
        <button
          type="button"
          className="nx-mobile-tabbar-btn"
          onClick={() => setModal({ type: 'switch_user' })}
        >
          <span className="nx-mobile-tabbar-icon">
            <span className="nx-mobile-tabbar-avatar mono">{user.avatarInitials}</span>
          </span>
          <span>{user.name}</span>
        </button>
      </nav>

      {activeConv && section === 'dialogs' && (
        <aside id="nx-contact-inspector" className="nx-contact-inspector" aria-label="Панель контакта" inert={!inspectorVisible}>
          {gestureEnabled && inspectorVisible && <div className="nx-inspector-gesture nx-inspector-gesture-close" aria-hidden="true" {...layout.gesture} />}
          <div className="nx-inspector-inner">
            <div className="nx-inspector-header">
              <h2>Контакт</h2>
              <button type="button" className="nx-btn nx-btn-ghost nx-btn-icon" aria-label="Закрыть панель контакта" onClick={() => setInspectorOpen(false)}><X size={16} /></button>
            </div>
            <div className="nx-inspector-identity"><div className="nx-avatar">{getInitials(activeConv.name)}</div><strong>{activeConv.name}</strong></div>
            <dl className="nx-inspector-details">
              {activeConv.phone && <><dt>Телефон</dt><dd>{activeConv.phone}</dd></>}
              {activeConv.kind && <><dt>Роль</dt><dd>{activeConv.kind}</dd></>}
              <dt>Ответственный</dt><dd>{activeConv.ownerName}</dd>
              {activeConv.isGroup && <><dt>Участники</dt><dd>{activeConv.memberCount}</dd></>}
            </dl>
            <div className="nx-chips">{activeConv.tags.map((tag) => <span key={tag} className="nx-chip">{tag}</span>)}</div>
            <button type="button" className="nx-btn nx-btn-sm" onClick={() => setModal({ type: 'rename_contact' })}>Переименовать контакт</button>
            {conversationMedia.length > 0 && <div>
              <div className="nx-section-label">Вложения</div>
              {conversationMedia.map((media, i) => (
                <button
                  type="button"
                  className="nx-inspector-media"
                  key={`${media.id}-${i}`}
                  onClick={() => setViewerMedia(media)}
                >
                  <FileText size={13} /> <span>{isCircleAttachment(media) ? 'Видеокружок' : media.fileName}</span>
                </button>
              ))}
            </div>}
          </div>
        </aside>
      )}

      {viewerMedia && <MediaViewerModal media={viewerMedia} onClose={() => setViewerMedia(null)} />}

      {contextMenu && (
        <MessageContextMenu
          state={contextMenu}
          currentUserId={user.id}
          isAdmin={user.globalRole === 'admin'}
          quickReactions={reactionPrefs.quick}
          onClose={() => setContextMenu(null)}
          onReact={(msg, emoji) => void reactToMessage(msg, emoji)}
          onMoreReactions={(msgId) => setFullReactionId(msgId)}
          onShowReactors={(msgId) => setReactionDetailsId(msgId)}
          onReply={(msg) => {
            setEditingMsg(null);
            setReplyToMsg(msg);
            textareaRef.current?.focus();
          }}
          onEdit={(msg) => {
            setReplyToMsg(null);
            setEditingMsg(msg);
            setDraft(msg.text);
            textareaRef.current?.focus();
          }}
          onCopy={(txt) => {
            void navigator.clipboard?.writeText(txt).catch(() => {});
            pushToast('Текст скопирован.', 'info');
          }}
          onTogglePin={(msg) => void handlePinMessage(msg.pinned ? null : msg.id)}
          onForward={(msg) => setModal({ type: 'forward', messages: [msg] })}
          onSelect={(msg) => toggleSelectMessage(msg.id)}
          isSelected={selectedMsgIds.includes(contextMenu.message.id)}
          onDelete={(msg) => void handleDeleteMessage(msg)}
        />
      )}

      {settings && <InteractionDialog title={settings === 'interface' ? 'Управление интерфейсом' : 'Реакции на сообщения'} onClose={() => setSettings(null)}>
        {settings === 'interface'
          ? <InterfaceSettings value={interfacePrefs} onChange={(patch) => savePersonalization({ interface: patch })} />
          : <ReactionSettings value={reactionPrefs} library={emojiLibrary} onChange={(patch) => savePersonalization({ reactions: patch })} />}
      </InteractionDialog>}

      {fullReactionMessage && <InteractionDialog title="Реакция на сообщение" onClose={() => setFullReactionId(null)}>
        <div className="nx-inline-emoji"><EmojiLibrary {...emojiLibrary} onSelectEmoji={(emoji) => {
          if (!isReactionEmoji(emoji)) return;
          void reactToMessage(fullReactionMessage, emoji);
          setFullReactionId(null);
        }} /></div>
      </InteractionDialog>}

      {reactionDetails && <InteractionDialog title="Кто отреагировал" onClose={() => setReactionDetailsId(null)}>
        <ul className="nx-reactor-list">
          {reactionDetails.map(({ emoji, userId }) => (
            <li key={userId}><span>{emoji}</span>{userId === user.id ? 'Вы' : reactorNames.get(userId) || 'Участник'}</li>
          ))}
        </ul>
      </InteractionDialog>}

      {/* =====================================================================
          MODALS
         ===================================================================== */}
      {modal?.type === 'org_create' && (
        <OrgFormModal
          title="Добавить организацию"
          submitLabel="Создать"
          onClose={() => setModal(null)}
          onSubmit={async (values) => {
            const res = await api.createOrganization(values);
            await loadOrganizations(res.organization.id);
            pushToast(`Организация «${res.organization.name}» создана.`, 'success');
          }}
        />
      )}

      {modal?.type === 'org_edit' && (
        <OrgFormModal
          title="Редактировать организацию"
          submitLabel="Сохранить"
          initial={modal.org}
          onClose={() => setModal(null)}
          onSubmit={async (values) => {
            await api.updateOrganization(modal.org.id, values);
            await loadOrganizations(activeOrgId);
            pushToast('Данные организации обновлены.', 'success');
          }}
        />
      )}

      {modal?.type === 'org_archive' && (
        <div className="nx-modal-backdrop" onClick={(e) => e.target === e.currentTarget && setModal(null)}>
          <div className="nx-modal" role="dialog" aria-modal="true" aria-label="Подтверждение архивации">
            <div className="nx-modal-header">
              <h3 className="nx-modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Archive size={17} style={{ color: 'var(--signal-red)' }} />
                <span>Архивировать «{modal.org.name}»?</span>
              </h3>
              <button type="button" className="nx-btn nx-btn-ghost nx-btn-icon" onClick={() => setModal(null)}>
                <X size={16} />
              </button>
            </div>
            <p style={{ margin: 0, fontSize: 13.5, color: 'var(--ink-secondary)' }}>
              Организация будет скрыта из активного списка. История переписок и аудита передач <b>не удаляется</b> и
              сохраняется в базе данных.
            </p>
            <div className="nx-modal-footer">
              <button type="button" className="nx-btn" onClick={() => setModal(null)}>
                Отмена
              </button>
              <button
                type="button"
                className="nx-btn nx-btn-danger"
                onClick={async () => {
                  try {
                    const res = await api.archiveOrganization(modal.org.id);
                    setModal(null);
                    await loadOrganizations();
                    pushToast(res.message, 'info');
                  } catch (err) {
                    pushToast(err instanceof Error ? err.message : 'Не удалось архивировать организацию.', 'error');
                  }
                }}
              >
                Подтвердить архивацию
              </button>
            </div>
          </div>
        </div>
      )}

      {modal?.type === 'new_contact' && (
        <SimpleFormModal
          title="Новый контакт"
          fields={[
            { name: 'name', label: 'Имя контакта', placeholder: 'Например: Серикбаев Арман', required: true },
            { name: 'phone', label: 'Телефон', placeholder: '+7 701 ...' },
            { name: 'kind', label: 'Категория', placeholder: 'Студент / Родитель' },
          ]}
          submitLabel="Добавить"
          onClose={() => setModal(null)}
          onSubmit={async (v) => {
            const res = await api.createConversation(activeOrgId, {
              name: v.name,
              phone: v.phone,
              kind: v.kind || 'Студент',
              isGroup: false,
            });
            await loadOrgWorkspace(activeOrgId);
            setActiveConvId(res.conversation.id);
            setMobileOpen(true);
            pushToast('Контакт добавлен.', 'success');
          }}
        />
      )}

      {modal?.type === 'new_group' && (
        <SimpleFormModal
          title="Новая группа WhatsApp"
          fields={[
            { name: 'name', label: 'Название группы', placeholder: 'Например: Родители Ast-College-253', required: true },
            { name: 'members', label: 'Количество участников', placeholder: '15' },
          ]}
          submitLabel="Создать группу"
          onClose={() => setModal(null)}
          onSubmit={async (v) => {
            const res = await api.createConversation(activeOrgId, {
              name: v.name,
              isGroup: true,
              memberCount: Math.max(1, Number(v.members) || 2),
            });
            await loadOrgWorkspace(activeOrgId);
            setActiveConvId(res.conversation.id);
            setMobileOpen(true);
            pushToast('Группа создана.', 'success');
          }}
        />
      )}

      {modal?.type === 'rename_contact' && activeConv && (
        <SimpleFormModal
          title="Переименовать контакт"
          fields={[{ name: 'name', label: 'Новое имя', defaultValue: activeConv.name, required: true }]}
          submitLabel="Сохранить"
          onClose={() => setModal(null)}
          onSubmit={async (v) => {
            const res = await api.updateConversation(activeConv.id, { name: v.name });
            setConversations((prev) => prev.map((c) => (c.id === activeConv.id ? { ...c, ...res.conversation } : c)));
          }}
        />
      )}

      {modal?.type === 'edit_phone' && activeConv && (
        <SimpleFormModal
          title="Телефон контакта"
          fields={[{ name: 'phone', label: 'Номер телефона', defaultValue: activeConv.phone, placeholder: '+7 ...' }]}
          submitLabel="Сохранить"
          onClose={() => setModal(null)}
          onSubmit={async (v) => {
            const res = await api.updateConversation(activeConv.id, { phone: v.phone });
            setConversations((prev) => prev.map((c) => (c.id === activeConv.id ? { ...c, ...res.conversation } : c)));
          }}
        />
      )}

      {modal?.type === 'custom_kind' && activeConv && (
        <SimpleFormModal
          title="Роль / метка контакта"
          fields={[
            {
              name: 'kind',
              label: 'Кто это (например: Студент, Родитель, Куратор)',
              defaultValue: activeConv.kind,
            },
          ]}
          submitLabel="Сохранить"
          onClose={() => setModal(null)}
          onSubmit={async (v) => {
            const res = await api.updateConversation(activeConv.id, { kind: v.kind });
            setConversations((prev) => prev.map((c) => (c.id === activeConv.id ? { ...c, ...res.conversation } : c)));
          }}
        />
      )}

      {modal?.type === 'incoming_sim' && activeConv && (
        <SimpleFormModal
          title="Симулировать входящее сообщение"
          fields={[
            {
              name: 'text',
              label: 'Текст от клиента (если диалог завершён, он автоматически откроется снова)',
              placeholder: 'Здравствуйте, подскажите...',
              multiline: true,
              required: true,
            },
          ]}
          submitLabel="Записать входящее"
          onClose={() => setModal(null)}
          onSubmit={async (v) => {
            const res = await api.recordIncoming(activeConv.id, v.text);
            setMessages((prev) => upsertMessage(prev, res.message));
            setConversations((prev) => prev.map((c) => (c.id === activeConv.id ? { ...c, ...res.conversation } : c)));
            if (res.reopened) pushToast('Диалог автоматически открыт после нового входящего сообщения.', 'info');
          }}
        />
      )}

      {modal?.type === 'quick_replies' && (
        <SimpleFormModal
          title="Быстрые фразы организации"
          fields={[
            {
              name: 'phrases',
              label: 'Каждая фраза с новой строки',
              defaultValue: quickReplies.map((q) => q.text).join('\n'),
              multiline: true,
            },
          ]}
          submitLabel="Сохранить фразы"
          onClose={() => setModal(null)}
          onSubmit={async (v) => {
            const list = v.phrases
              .split('\n')
              .map((s) => s.trim())
              .filter(Boolean);
            const res = await api.saveQuickReplies(activeOrgId, list);
            setQuickReplies(res.quickReplies);
            pushToast('Быстрые фразы сохранены.', 'success');
          }}
        />
      )}

      {modal?.type === 'forward' && activeConv && (
        <ForwardModal
          conversations={conversations.filter((c) => c.id !== activeConv.id && c.status === 'open')}
          onClose={() => setModal(null)}
          onForward={async (targetIds) => {
            let totalForwarded = 0;
            for (const msg of modal.messages) {
              const res = await api.forwardMessage(activeConv.id, msg.id, targetIds);
              totalForwarded += res.forwardedCount;
            }
            setSelectedMsgIds([]);
            await loadOrgWorkspace(activeOrgId);
            pushToast(
              modal.messages.length > 1
                ? `Переслано сообщений: ${modal.messages.length} (доставок: ${totalForwarded}).`
                : `Сообщение переслано (${totalForwarded}).`,
              'success'
            );
          }}
        />
      )}

      {modal?.type === 'transfer_audit' && (
        <div className="nx-modal-backdrop" onClick={(e) => e.target === e.currentTarget && setModal(null)}>
          <div className="nx-modal" role="dialog" aria-modal="true" aria-label="История передач диалога">
            <div className="nx-modal-header">
              <h3 className="nx-modal-title">Аудит передач диалога</h3>
              <button type="button" className="nx-btn nx-btn-ghost nx-btn-icon" onClick={() => setModal(null)}>
                <X size={16} />
              </button>
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
              В чате отображается только последнее успешное уведомление о передаче. Полная история хранится здесь для
              аудита.
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 320, overflowY: 'auto' }}>
              {transferAudit.length === 0 ? (
                <div style={{ fontSize: 13, color: 'var(--ink-muted)', padding: 12 }}>Передач по этому диалогу не было.</div>
              ) : (
                transferAudit.map((rec) => (
                  <div key={rec.id} style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '8px 10px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <span
                        className={`nx-chip ${
                          rec.outcome === 'accepted'
                            ? 'green'
                            : rec.outcome === 'rejected' || rec.outcome === 'expired'
                              ? 'red'
                              : 'amber'
                        }`}
                      >
                        {rec.outcome}
                      </span>
                      <span className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                        {new Date(rec.timestamp).toLocaleString('ru-RU')}
                      </span>
                    </div>
                    <div style={{ fontSize: 12.5, marginTop: 4 }}>{rec.details}</div>
                  </div>
                ))
              )}
            </div>
            <div className="nx-modal-footer">
              <button type="button" className="nx-btn nx-btn-primary" onClick={() => setModal(null)}>
                Закрыть
              </button>
            </div>
          </div>
        </div>
      )}

      {modal?.type === 'create_sticker' && (
        <StickerCreatorModal
          packs={stickerPacks}
          currentUserId={user.id}
          conversationMedia={conversationMedia}
          onClose={() => setModal(null)}
          onSubmit={async (params) => {
            await api.uploadSticker(params);
            await loadStickers();
            pushToast('Стикер создан и сохранён в вашей коллекции.', 'success');
          }}
        />
      )}

      {modal?.type === 'import_wa_stickers' && (
        <WhatsAppStickerImportModal
          note={whatsappImportNote}
          onClose={() => setModal(null)}
          onImport={async (files, packName) => {
            const res = await api.importWhatsAppStickers(files, packName);
            await loadStickers();
            pushToast(`Импортировано стикеров: ${res.imported.length}`, 'success');
            return { importedCount: res.imported.length, skipped: res.skipped };
          }}
        />
      )}

      {modal?.type === 'record_video_note' && activeConv && (
        <VideoNoteRecorderModal
          onClose={() => setModal(null)}
          onRecorded={handleSendVideoNote}
        />
      )}

      {modal?.type === 'group_manage' && activeConv && activeConv.channelType === 'group' && (
        <GroupManageModal
          conversation={activeConv}
          currentUserId={user.id}
          onClose={() => setModal(null)}
          onNotify={pushToast}
          onUpdated={(updatedConv) => {
            setConversations((prev) => prev.map((c) => (c.id === updatedConv.id ? { ...c, ...updatedConv } : c)));
            if (activeOrgId) void loadOrgWorkspace(activeOrgId);
            void loadConversationMessages(updatedConv.id, false);
          }}
          onOpenDirect={async (targetUserId) => {
            try {
              const res = await api.createDirectChat(targetUserId, activeOrgId || undefined);
              setSection('dialogs');
              setConversations((prev) => {
                const exists = prev.some((c) => c.id === res.conversation.id);
                return exists ? prev.map((c) => (c.id === res.conversation.id ? res.conversation : c)) : [res.conversation, ...prev];
              });
              setActiveConvId(res.conversation.id);
              setMobileOpen(true);
            } catch (err) {
              pushToast(err instanceof Error ? err.message : 'Не удалось открыть личный чат.', 'error');
            }
          }}
          onLeft={() => {
            setConversations((prev) => prev.filter((c) => c.id !== activeConv.id));
            setActiveConvId(null);
            setMobileOpen(false);
            pushToast('Вы вышли из группы.', 'info');
          }}
        />
      )}

      {(modal?.type === 'new_direct_chat' || modal?.type === 'new_user_group') && (
        <UserDirectoryModal
          mode={modal.type === 'new_direct_chat' ? 'direct' : 'group'}
          organizationId={activeOrgId || undefined}
          onClose={() => setModal(null)}
          onSelectConversation={(conv) => {
            setSection('dialogs');
            setConversations((prev) => {
              const exists = prev.some((c) => c.id === conv.id);
              return exists ? prev.map((c) => (c.id === conv.id ? conv : c)) : [conv, ...prev];
            });
            setActiveConvId(conv.id);
            setMobileOpen(true);
            if (activeOrgId) void loadOrgWorkspace(activeOrgId);
          }}
        />
      )}

      {modal?.type === 'switch_user' && (
        <div className="nx-modal-backdrop" onClick={(e) => e.target === e.currentTarget && setModal(null)}>
          <div className="nx-modal" role="dialog" aria-modal="true" aria-label={demoUsers.length > 0 ? 'Смена сотрудника' : 'Аккаунт'}>
            <div className="nx-modal-header">
              <h3 className="nx-modal-title">{demoUsers.length > 0 ? 'Сменить активного пользователя' : 'Ваш аккаунт'}</h3>
              <button type="button" className="nx-btn nx-btn-ghost nx-btn-icon" onClick={() => setModal(null)}>
                <X size={16} />
              </button>
            </div>
            {demoUsers.length > 0 ? (
              <>
                <div style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
                  Позволяет проверить права ролей (Администратор / Менеджер / Сотрудник), изоляцию организаций и принятие
                  15-секундных передач.
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {demoUsers.map((u) => {
                    const displayName = formatUserDisplayName(u.name, { email: u.email, globalRole: u.globalRole });
                    return (
                    <button
                      key={u.id}
                      type="button"
                      className={`nx-btn ${u.id === user.id ? 'nx-btn-primary' : ''}`}
                      style={{ justifyContent: 'space-between', height: 42, padding: '0 12px' }}
                      onClick={async () => {
                        setModal(null);
                        await bootstrapSession(u.id);
                        pushToast(`Вы вошли как ${displayName} (${ROLE_LABELS[u.globalRole]}).`, 'info');
                      }}
                    >
                      <span>
                        {displayName} ({u.email})
                      </span>
                      <span className="mono" style={{ fontSize: 11 }}>
                        {ROLE_LABELS[u.globalRole]}
                      </span>
                    </button>
                    );
                  })}
                </div>
              </>
            ) : (
              <>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 0' }}>
                  <label style={{ position: 'relative', cursor: 'pointer' }} title="Сменить фото профиля">
                    <UserAvatar initials={user.avatarInitials} avatarUrl={user.avatarUrl} size={48} fontSize={15} />
                    <span className="nx-avatar-edit-badge">
                      <Camera size={11} />
                    </span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      style={{ display: 'none' }}
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        try {
                          const res = await api.uploadAvatar(file);
                          setUser(res.user);
                          pushToast('Фото профиля обновлено.', 'success');
                        } catch (err) {
                          pushToast(err instanceof Error ? err.message : 'Не удалось загрузить фото.', 'error');
                        }
                      }}
                    />
                  </label>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontWeight: 700, fontSize: 15 }}>{user.name}</div>
                    <div className="mono" style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                      {user.username ? `@${user.username} · ` : ''}
                      {user.email}
                    </div>
                  </div>
                </div>
                <AccountProfileEditor
                  user={user}
                  onUpdated={(nextUser) => {
                    setUser(nextUser);
                    pushToast('Профиль обновлён.', 'success');
                  }}
                />
                {pushState !== 'unsupported' && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      padding: '10px 12px',
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--border)',
                      background: 'var(--bg-soft)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                      {pushState === 'enabled' ? (
                        <Bell size={16} style={{ color: 'var(--signal-green)', flex: 'none' }} />
                      ) : (
                        <BellOff size={16} style={{ color: 'var(--ink-muted)', flex: 'none' }} />
                      )}
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13, fontWeight: 600 }}>Push-уведомления</div>
                        <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                          {pushState === 'enabled'
                            ? 'Включены (шторка и экран блокировки)'
                            : pushState === 'denied'
                              ? 'Заблокированы в настройках браузера'
                              : pushState === 'ios_needs_pwa'
                                ? 'Добавьте сайт на экран «Домой» на iOS'
                                : 'Выключены на этом устройстве'}
                        </div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6, flex: 'none' }}>
                      {pushState === 'enabled' && (
                        <button
                          type="button"
                          className="nx-btn nx-btn-sm"
                          onClick={async () => {
                            try {
                              const r = await api.sendTestPush();
                              pushToast(
                                r.delivered > 0
                                  ? 'Тестовое уведомление отправлено!'
                                  : 'Сверните вкладку или проверьте разрешение браузера.',
                                r.delivered > 0 ? 'success' : 'amber'
                              );
                            } catch {
                              pushToast('Не удалось отправить тестовое уведомление.', 'error');
                            }
                          }}
                        >
                          Тест
                        </button>
                      )}
                      <button
                        type="button"
                        className={`nx-btn nx-btn-sm ${pushState === 'enabled' ? '' : 'nx-btn-primary'}`}
                        disabled={pushBusy || pushState === 'denied' || pushState === 'ios_needs_pwa'}
                        onClick={() => void handleTogglePush()}
                      >
                        {pushBusy ? '...' : pushState === 'enabled' ? 'Выкл' : 'Включить'}
                      </button>
                    </div>
                  </div>
                )}
                <div className="nx-modal-footer">
                  <button type="button" className="nx-btn" onClick={() => setModal(null)}>
                    Закрыть
                  </button>
                  <button type="button" className="nx-btn nx-btn-danger" onClick={handleLogout}>
                    <LogOut size={14} />
                    <span>Выйти</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Toasts */}
      <div className="nx-toast-stack" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`nx-toast ${t.tone}`}>
            <span>{t.text}</span>
            <button
              type="button"
              onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
              aria-label="Закрыть уведомление"
            >
              <X size={14} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

// =============================================================================
// Helper Modals
// =============================================================================
function OrgFormModal({
  title,
  submitLabel,
  initial,
  onSubmit,
  onClose,
}: {
  title: string;
  submitLabel: string;
  initial?: Organization;
  onSubmit: (v: { name: string; category: OrgCategory; description: string; phone: string }) => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState(initial?.name || '');
  const [category, setCategory] = useState<OrgCategory>(initial?.category || 'edu');
  const [description, setDescription] = useState(initial?.description || '');
  const [phone, setPhone] = useState(initial?.phone || '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) {
      setError('Название должно содержать минимум 2 символа.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onSubmit({ name: name.trim(), category, description: description.trim(), phone: phone.trim() });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка сохранения.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="nx-modal-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <form className="nx-modal" onSubmit={handleSave} role="dialog" aria-modal="true" aria-label={title}>
        <div className="nx-modal-header">
          <h3 className="nx-modal-title">{title}</h3>
          <button type="button" className="nx-btn nx-btn-ghost nx-btn-icon" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        {error && <div className="nx-alert nx-alert-red">{error}</div>}
        <div className="nx-field">
          <label>Название организации</label>
          <input className="nx-input" value={name} onChange={(e) => setName(e.target.value)} autoFocus required />
        </div>
        <div className="nx-field">
          <label>Профиль</label>
          <select className="nx-input" value={category} onChange={(e) => setCategory(e.target.value as OrgCategory)}>
            <option value="edu">Образование</option>
            <option value="sales">Продажи</option>
            <option value="support">Поддержка</option>
            <option value="other">Другое</option>
          </select>
        </div>
        <div className="nx-field">
          <label>Описание</label>
          <input className="nx-input" value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <div className="nx-field">
          <label>Рабочий телефон</label>
          <input className="nx-input" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+7 ..." />
        </div>
        <div className="nx-modal-footer">
          <button type="button" className="nx-btn" onClick={onClose} disabled={busy}>
            Отмена
          </button>
          <button type="submit" className="nx-btn nx-btn-primary" disabled={busy}>
            {busy ? 'Сохранение...' : submitLabel}
          </button>
        </div>
      </form>
    </div>
  );
}

function SimpleFormModal({
  title,
  fields,
  submitLabel,
  onSubmit,
  onClose,
}: {
  title: string;
  fields: Array<{ name: string; label: string; placeholder?: string; defaultValue?: string; required?: boolean; multiline?: boolean }>;
  submitLabel: string;
  onSubmit: (values: Record<string, string>) => Promise<void>;
  onClose: () => void;
}) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(fields.map((f) => [f.name, f.defaultValue || '']))
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    for (const f of fields) {
      if (f.required && !values[f.name]?.trim()) {
        setError(`Заполните поле «${f.label}».`);
        return;
      }
    }
    setBusy(true);
    setError('');
    try {
      await onSubmit(values);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="nx-modal-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <form className="nx-modal" onSubmit={handleSubmit} role="dialog" aria-modal="true" aria-label={title}>
        <div className="nx-modal-header">
          <h3 className="nx-modal-title">{title}</h3>
          <button type="button" className="nx-btn nx-btn-ghost nx-btn-icon" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        {error && <div className="nx-alert nx-alert-red">{error}</div>}
        {fields.map((f, idx) => (
          <div className="nx-field" key={f.name}>
            <label>{f.label}</label>
            {f.multiline ? (
              <textarea
                className="nx-textarea"
                rows={5}
                placeholder={f.placeholder}
                value={values[f.name] || ''}
                autoFocus={idx === 0}
                onChange={(e) => setValues((p) => ({ ...p, [f.name]: e.target.value }))}
              />
            ) : (
              <input
                className="nx-input"
                placeholder={f.placeholder}
                value={values[f.name] || ''}
                autoFocus={idx === 0}
                onChange={(e) => setValues((p) => ({ ...p, [f.name]: e.target.value }))}
              />
            )}
          </div>
        ))}
        <div className="nx-modal-footer">
          <button type="button" className="nx-btn" onClick={onClose} disabled={busy}>
            Отмена
          </button>
          <button type="submit" className="nx-btn nx-btn-primary" disabled={busy}>
            {busy ? 'Сохранение...' : submitLabel}
          </button>
        </div>
      </form>
    </div>
  );
}

function ForwardModal({
  conversations,
  onForward,
  onClose,
}: {
  conversations: Conversation[];
  onForward: (ids: string[]) => Promise<void>;
  onClose: () => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  return (
    <div className="nx-modal-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="nx-modal" role="dialog" aria-modal="true" aria-label="Переслать сообщение">
        <div className="nx-modal-header">
          <h3 className="nx-modal-title">Переслать сообщение</h3>
          <button type="button" className="nx-btn nx-btn-ghost nx-btn-icon" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <div className="nx-bc-recipients">
          {conversations.map((c) => (
            <label key={c.id} className="nx-bc-recipient-row">
              <input
                type="checkbox"
                checked={selected.includes(c.id)}
                onChange={() =>
                  setSelected((prev) => (prev.includes(c.id) ? prev.filter((x) => x !== c.id) : [...prev, c.id]))
                }
              />
              <span>{c.name}</span>
            </label>
          ))}
        </div>
        <div className="nx-modal-footer">
          <button type="button" className="nx-btn" onClick={onClose} disabled={busy}>
            Отмена
          </button>
          <button
            type="button"
            className="nx-btn nx-btn-primary"
            disabled={busy || !selected.length}
            onClick={async () => {
              setBusy(true);
              try {
                await onForward(selected);
                onClose();
              } finally {
                setBusy(false);
              }
            }}
          >
            Переслать ({selected.length})
          </button>
        </div>
      </div>
    </div>
  );
}

function AccountProfileEditor({ user, onUpdated }: { user: User; onUpdated: (user: User) => void }) {
  const [name, setName] = useState(user.name);
  const [username, setUsername] = useState(user.username || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const dirty =
    name.trim() !== user.name ||
    username.trim().replace(/^@/, '').toLowerCase() !== (user.username || '').toLowerCase();

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dirty) return;
    setBusy(true);
    setError('');
    try {
      const res = await api.updateProfile({
        name: name.trim(),
        username: username.trim().replace(/^@/, '').toLowerCase(),
      });
      onUpdated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось обновить профиль.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {error && <div className="nx-alert nx-alert-red">{error}</div>}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        <div className="nx-field">
          <label>Имя</label>
          <input
            className="nx-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            minLength={2}
            maxLength={60}
            required
          />
        </div>
        <div className="nx-field">
          <label>@username</label>
          <input
            className="nx-input"
            value={username}
            onChange={(e) => setUsername(e.target.value.replace(/[^a-zA-Z0-9_@]/g, ''))}
            minLength={3}
            maxLength={25}
            placeholder="alex_2026"
            required
          />
        </div>
      </div>
      {dirty && (
        <button type="submit" className="nx-btn nx-btn-primary nx-btn-sm" disabled={busy}>
          {busy ? 'Сохранение...' : 'Сохранить имя и @username'}
        </button>
      )}
    </form>
  );
}

export default App;
