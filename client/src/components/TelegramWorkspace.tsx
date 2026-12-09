import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Download,
  FileText,
  KeyRound,
  LogOut,
  MessageCircle,
  Phone,
  Radio,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { api, resolveAssetUrl, resolveDownloadUrl } from '../api/client';
import type { TelegramBridgeStatus, TelegramChatMessage, TelegramDialogSummary } from '../types';

type DialogFilter = 'all' | 'users' | 'groups' | 'bots' | 'channels';

const FILTER_LABELS: Array<{ id: DialogFilter; label: string }> = [
  { id: 'all', label: 'Все' },
  { id: 'users', label: 'Личные' },
  { id: 'groups', label: 'Группы' },
  { id: 'bots', label: 'Боты' },
  { id: 'channels', label: 'Каналы' },
];

function getInitials(title: string): string {
  const words = title.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  return title.trim().slice(0, 2).toUpperCase() || 'TG';
}

function getTypeBadge(type: TelegramDialogSummary['type']): string | null {
  if (type === 'group') return 'Группа';
  if (type === 'bot') return 'Бот';
  if (type === 'channel') return 'Канал';
  return null;
}

export const TelegramWorkspace: React.FC = () => {
  const [status, setStatus] = useState<TelegramBridgeStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);

  // Auth wizard state
  const [authMode, setAuthMode] = useState<'qr' | 'phone'>('qr');
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrNeedsPassword, setQrNeedsPassword] = useState(false);
  const [qrPassword, setQrPassword] = useState('');
  const [authStep, setAuthStep] = useState<'phone' | 'code' | 'password'>('phone');
  const [deliveryHint, setDeliveryHint] = useState<string | null>(null);
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Dialogs & active chat state
  const [filter, setFilter] = useState<DialogFilter>('all');
  const [search, setSearch] = useState('');
  const [dialogs, setDialogs] = useState<TelegramDialogSummary[]>([]);
  const [loadingDialogs, setLoadingDialogs] = useState(false);
  const [activePeerId, setActivePeerId] = useState<string | null>(null);
  const [messages, setMessages] = useState<TelegramChatMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [brokenAvatars, setBrokenAvatars] = useState<Record<string, boolean>>({});

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const loadStatus = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const res = await api.getTelegramStatus();
      setStatus(res);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Не удалось проверить статус Telegram.');
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  const loadDialogs = useCallback(async (currentFilter: DialogFilter = filter) => {
    setLoadingDialogs(true);
    setChatError(null);
    try {
      const res = await api.getTelegramDialogs(currentFilter, 50);
      setDialogs(res.dialogs);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Не удалось загрузить чаты Telegram.');
    } finally {
      setLoadingDialogs(false);
    }
  }, [filter]);

  const loadMessages = useCallback(async (peerId: string) => {
    setLoadingMessages(true);
    setChatError(null);
    try {
      const res = await api.getTelegramMessages(peerId, 45);
      setMessages(res.messages);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Не удалось загрузить сообщения чата.');
    } finally {
      setLoadingMessages(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const startQrFlow = useCallback(async () => {
    setAuthBusy(true);
    setAuthError(null);
    setQrNeedsPassword(false);
    try {
      const res = await api.startTelegramQr();
      setQrDataUrl(res.qrDataUrl);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Не удалось создать QR-код.');
    } finally {
      setAuthBusy(false);
    }
  }, []);

  // Auto-generate QR when user is on QR tab and not connected
  useEffect(() => {
    if (!loadingStatus && status?.apiConfigured && !status.connected && authMode === 'qr' && !qrDataUrl && !authBusy) {
      void startQrFlow();
    }
  }, [loadingStatus, status?.apiConfigured, status?.connected, authMode, qrDataUrl, authBusy, startQrFlow]);

  // Poll QR login status every 2.5s until scanned
  useEffect(() => {
    if (!status?.apiConfigured || status.connected || authMode !== 'qr' || !qrDataUrl || qrNeedsPassword) return;
    let active = true;
    const timer = window.setInterval(async () => {
      if (!active || document.visibilityState !== 'visible') return;
      try {
        const res = await api.pollTelegramQr();
        if (!active) return;
        if (res.status === 'connected') {
          setStatus({ apiConfigured: true, connected: true, account: res.account || null });
          setQrDataUrl(null);
          setQrNeedsPassword(false);
          setQrPassword('');
        } else if (res.status === 'password_required') {
          setQrNeedsPassword(true);
          setAuthError('QR-код принят! Введите ваш облачный пароль Telegram (2FA).');
        } else if (res.status === 'pending' && res.qrDataUrl) {
          setQrDataUrl(res.qrDataUrl);
        } else if (res.status === 'expired') {
          void startQrFlow();
        }
      } catch {
        // transient poll error ignored
      }
    }, 2500);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [status?.apiConfigured, status?.connected, authMode, qrDataUrl, qrNeedsPassword, startQrFlow]);

  const handleQrPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!qrPassword.trim() || authBusy) return;
    setAuthBusy(true);
    setAuthError(null);
    try {
      const res = await api.pollTelegramQr(qrPassword.trim());
      if (res.status === 'connected') {
        setStatus({ apiConfigured: true, connected: true, account: res.account || null });
        setQrDataUrl(null);
        setQrNeedsPassword(false);
        setQrPassword('');
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Неверный облачный пароль (2FA).');
    } finally {
      setAuthBusy(false);
    }
  };

  useEffect(() => {
    if (status?.connected) {
      void loadDialogs(filter);
    }
  }, [status?.connected, filter, loadDialogs]);

  useEffect(() => {
    if (status?.connected && activePeerId) {
      void loadMessages(activePeerId);
    }
  }, [status?.connected, activePeerId, loadMessages]);

  // Subscribe to real-time Telegram incoming messages via SSE
  useEffect(() => {
    if (!status?.connected) return;
    const unsubscribe = api.subscribeTelegramStream((incoming) => {
      setDialogs((prev) => {
        const idx = prev.findIndex((d) => d.id === incoming.peerId);
        if (idx === -1) return prev;
        const target = prev[idx];
        const preview =
          incoming.text ||
          (incoming.media?.kind === 'photo'
            ? '📷 Фото'
            : incoming.media?.kind === 'video'
              ? '🎬 Видео'
              : incoming.media?.kind === 'voice'
                ? '🎤 Голосовое'
                : incoming.media?.kind === 'sticker'
                  ? '✨ Стикер'
                  : '📎 Файл');
        const updated: TelegramDialogSummary = {
          ...target,
          lastMessageText: preview,
          lastMessageAt: incoming.createdAt,
          timeLabel: incoming.timeLabel,
          unreadCount: incoming.peerId === activePeerId ? 0 : target.unreadCount + (incoming.direction === 'in' ? 1 : 0),
        };
        return [updated, ...prev.filter((_, i) => i !== idx)];
      });

      if (incoming.peerId === activePeerId) {
        setMessages((prev) => {
          if (prev.some((m) => m.id === incoming.id)) return prev;
          return [...prev, incoming];
        });
      }
    });
    return unsubscribe;
  }, [status?.connected, activePeerId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, activePeerId]);

  const filteredDialogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return dialogs;
    return dialogs.filter(
      (d) =>
        d.title.toLowerCase().includes(q) ||
        (d.username && d.username.toLowerCase().includes(q)) ||
        d.lastMessageText.toLowerCase().includes(q)
    );
  }, [dialogs, search]);

  const activeDialog = useMemo(
    () => dialogs.find((d) => d.id === activePeerId) || null,
    [dialogs, activePeerId]
  );

  const handleSendCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (authBusy || !phone.trim()) return;
    setAuthBusy(true);
    setAuthError(null);
    try {
      const res = await api.sendTelegramCode(phone.trim());
      setDeliveryHint(res.deliveryHint || null);
      setAuthStep('code');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Не удалось отправить код.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (authBusy) return;
    setAuthBusy(true);
    setAuthError(null);
    try {
      const res = await api.verifyTelegramCode(code.trim(), authStep === 'password' ? password : undefined);
      if (res.needsPassword) {
        setAuthStep('password');
        setAuthError('У вас включена двухэтапная аутентификация (2FA). Введите облачный пароль Telegram.');
      } else if (res.connected) {
        setStatus({ apiConfigured: true, connected: true, account: res.account || null });
        setAuthStep('phone');
        setCode('');
        setPassword('');
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Ошибка подтверждения кода.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleDisconnect = async () => {
    if (!window.confirm('Отключить ваш аккаунт Telegram от NEXUS и удалить сессию с сервера?')) return;
    setAuthBusy(true);
    try {
      await api.disconnectTelegram();
      setStatus((prev) => (prev ? { ...prev, connected: false, account: null } : null));
      setDialogs([]);
      setMessages([]);
      setActivePeerId(null);
      setAuthStep('phone');
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Не удалось отключить Telegram.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!activePeerId || !text || sending) return;
    setSending(true);
    setChatError(null);
    try {
      const res = await api.sendTelegramMessage(activePeerId, text);
      setDraft('');
      setMessages((prev) => (prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]));
      setDialogs((prev) => {
        const idx = prev.findIndex((d) => d.id === activePeerId);
        if (idx === -1) return prev;
        const updated = {
          ...prev[idx],
          lastMessageText: res.message.text,
          lastMessageAt: res.message.createdAt,
          timeLabel: res.message.timeLabel,
        };
        return [updated, ...prev.filter((_, i) => i !== idx)];
      });
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Не удалось отправить сообщение.');
    } finally {
      setSending(false);
    }
  };

  if (loadingStatus) {
    return (
      <div className="nx-tg-center">
        <span className="mono" style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
          NEXUS // Подключение к Telegram Bridge...
        </span>
      </div>
    );
  }

  if (!status?.apiConfigured) {
    return (
      <div className="nx-tg-center">
        <div className="nx-tg-auth-card">
          <div className="nx-tg-auth-head">
            <MessageCircle size={20} />
            <h2>Telegram-синхронизация ожидает настройки</h2>
          </div>
          <p className="nx-tg-auth-desc">
            Чтобы пользователи могли входить в свой Telegram по номеру и коду, добавьте на сервере Railway переменные{' '}
            <code>TELEGRAM_API_ID</code> и <code>TELEGRAM_API_HASH</code> с сайта <b>my.telegram.org</b>.
          </p>
          <button type="button" className="nx-btn nx-btn-sm" onClick={() => void loadStatus()}>
            <RefreshCw size={13} />
            <span>Проверить снова</span>
          </button>
        </div>
      </div>
    );
  }

  if (!status.connected) {
    return (
      <div className="nx-tg-center">
        <div className="nx-tg-auth-card">
          <div className="nx-tg-auth-head">
            <MessageCircle size={20} />
            <h2>Подключить ваш Telegram</h2>
          </div>
          <p className="nx-tg-auth-desc">
            Войдите по номеру телефона и коду из Telegram, чтобы видеть здесь ваши личные чаты, группы, каналы и ботов в
            реальном времени.
          </p>

          <div className="nx-tg-security-note">
            <ShieldCheck size={15} style={{ flex: 'none', color: 'var(--signal-green)' }} />
            <span>
              Сессия шифруется (AES-256-GCM) и видна <b>только вашему аккаунту NEXUS</b>. Отключить Telegram и удалить
              сессию можно в любой момент в 1 клик.
            </span>
          </div>

          <div className="nx-tg-filters" style={{ padding: 0, borderBottom: 'none' }} role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={authMode === 'qr'}
              className={`nx-tg-filter-btn ${authMode === 'qr' ? 'active' : ''}`}
              onClick={() => {
                setAuthMode('qr');
                setAuthError(null);
              }}
            >
              По QR-коду (быстро)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={authMode === 'phone'}
              className={`nx-tg-filter-btn ${authMode === 'phone' ? 'active' : ''}`}
              onClick={() => {
                setAuthMode('phone');
                setAuthError(null);
              }}
            >
              По номеру телефона
            </button>
          </div>

          {authError && (
            <div className="nx-support-error" style={{ margin: 0 }} role="alert">
              {authError}
            </div>
          )}

          {authMode === 'qr' ? (
            qrNeedsPassword ? (
              <form className="nx-tg-auth-form" onSubmit={handleQrPasswordSubmit}>
                <label className="nx-tg-label">
                  <span className="mono">ОБЛАЧНЫЙ ПАРОЛЬ TELEGRAM (2FA)</span>
                  <div className="nx-tg-input-wrap">
                    <KeyRound size={14} />
                    <input
                      type="password"
                      placeholder="Введите пароль 2FA"
                      value={qrPassword}
                      onChange={(e) => setQrPassword(e.target.value)}
                      disabled={authBusy}
                      required
                    />
                  </div>
                </label>
                <button type="submit" className="nx-btn nx-btn-primary" disabled={authBusy || !qrPassword.trim()}>
                  {authBusy ? 'Проверяем...' : 'Завершить вход'}
                </button>
              </form>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
                {qrDataUrl ? (
                  <img
                    src={qrDataUrl}
                    alt="QR-код входа в Telegram"
                    style={{ width: 220, height: 220, borderRadius: 12, border: '1px solid var(--border)', background: '#fff' }}
                  />
                ) : (
                  <div className="nx-tg-empty mono">Генерация QR-кода...</div>
                )}
                <ol style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, lineHeight: 1.55, color: 'var(--ink-secondary)' }}>
                  <li>Откройте <b>Telegram</b> на телефоне</li>
                  <li>Зайдите в <b>Настройки → Устройства → Подключить устройство</b></li>
                  <li>Наведите камеру на QR-код выше — вход произойдёт автоматически за 2 секунды</li>
                </ol>
                <button type="button" className="nx-btn nx-btn-sm" onClick={() => void startQrFlow()} disabled={authBusy}>
                  <RefreshCw size={12} />
                  <span>Обновить QR-код</span>
                </button>
              </div>
            )
          ) : authStep === 'phone' ? (
            <form className="nx-tg-auth-form" onSubmit={handleSendCode}>
              <label className="nx-tg-label">
                <span className="mono">НОМЕР ТЕЛЕФОНА TELEGRAM</span>
                <div className="nx-tg-input-wrap">
                  <Phone size={14} />
                  <input
                    type="tel"
                    placeholder="+7 700 123 45 67"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    disabled={authBusy}
                    required
                  />
                </div>
              </label>
              <button type="submit" className="nx-btn nx-btn-primary" disabled={authBusy || phone.trim().length < 8}>
                {authBusy ? 'Отправляем код...' : 'Получить код в Telegram'}
              </button>
            </form>
          ) : (
            <form className="nx-tg-auth-form" onSubmit={handleVerify}>
              {deliveryHint && (
                <div style={{ fontSize: 12, color: 'var(--ink-secondary)', lineHeight: 1.45 }}>{deliveryHint}</div>
              )}
              <label className="nx-tg-label">
                <span className="mono">КОД ИЗ TELEGRAM ({phone})</span>
                <div className="nx-tg-input-wrap">
                  <KeyRound size={14} />
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="12345"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    disabled={authBusy || authStep === 'password'}
                    required={authStep === 'code'}
                  />
                </div>
              </label>

              {authStep === 'password' && (
                <label className="nx-tg-label">
                  <span className="mono">ОБЛАЧНЫЙ ПАРОЛЬ (2FA)</span>
                  <div className="nx-tg-input-wrap">
                    <KeyRound size={14} />
                    <input
                      type="password"
                      placeholder="Введите пароль 2FA"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      disabled={authBusy}
                      required
                    />
                  </div>
                </label>
              )}

              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="nx-btn"
                  disabled={authBusy}
                  onClick={() => {
                    setAuthStep('phone');
                    setCode('');
                    setPassword('');
                    setAuthError(null);
                  }}
                >
                  Назад
                </button>
                <button type="submit" className="nx-btn nx-btn-primary" style={{ flex: 1 }} disabled={authBusy}>
                  {authBusy ? 'Входим...' : 'Подключить Telegram'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="nx-tg-layout">
      {/* Left column: Telegram dialogs list */}
      <aside className={`nx-tg-sidebar ${activePeerId ? 'has-active' : ''}`}>
        <div className="nx-tg-bar">
          <div className="nx-tg-account">
            <span className="nx-tg-live-dot" title="Синхронизация активна" />
            <div style={{ minWidth: 0 }}>
              <div className="nx-tg-acc-name">{status.account?.name || 'Telegram'}</div>
              <div className="nx-tg-acc-sub mono">
                {status.account?.username ? `@${status.account.username}` : status.account?.phone || 'LIVE'}
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 4 }}>
            <button
              type="button"
              className="nx-btn nx-btn-ghost nx-btn-icon"
              title="Обновить список чатов"
              onClick={() => void loadDialogs(filter)}
              disabled={loadingDialogs}
            >
              <RefreshCw size={14} />
            </button>
            <button
              type="button"
              className="nx-btn nx-btn-ghost nx-btn-icon"
              title="Отключить Telegram"
              onClick={() => void handleDisconnect()}
              disabled={authBusy}
            >
              <LogOut size={14} />
            </button>
          </div>
        </div>

        <div className="nx-tg-search">
          <Search size={13} />
          <input
            type="text"
            placeholder="Поиск чатов, групп и ботов..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <div className="nx-tg-filters" role="tablist">
          {FILTER_LABELS.map((f) => (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={filter === f.id}
              className={`nx-tg-filter-btn ${filter === f.id ? 'active' : ''}`}
              onClick={() => setFilter(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="nx-tg-list">
          {loadingDialogs && dialogs.length === 0 ? (
            <div className="nx-tg-empty mono">Загрузка диалогов Telegram...</div>
          ) : filteredDialogs.length === 0 ? (
            <div className="nx-tg-empty">Ничего не найдено</div>
          ) : (
            filteredDialogs.map((d) => {
              const badge = getTypeBadge(d.type);
              const showImg = d.hasAvatar && !brokenAvatars[d.id];
              return (
                <button
                  key={d.id}
                  type="button"
                  className={`nx-tg-dialog ${activePeerId === d.id ? 'active' : ''}`}
                  onClick={() => setActivePeerId(d.id)}
                >
                  <div className="nx-tg-avatar">
                    {showImg ? (
                      <img
                        src={resolveAssetUrl(`/api/telegram/avatar/${encodeURIComponent(d.id)}`)}
                        alt=""
                        onError={() => setBrokenAvatars((prev) => ({ ...prev, [d.id]: true }))}
                      />
                    ) : (
                      <span>{getInitials(d.title)}</span>
                    )}
                  </div>
                  <div className="nx-tg-dialog-body">
                    <div className="nx-tg-dialog-top">
                      <span className="nx-tg-dialog-title">{d.title}</span>
                      <span className="nx-tg-dialog-time mono">{d.timeLabel}</span>
                    </div>
                    <div className="nx-tg-dialog-bottom">
                      <span className="nx-tg-dialog-preview">{d.lastMessageText}</span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flex: 'none' }}>
                        {badge && <span className="nx-tg-type-pill mono">{badge}</span>}
                        {d.unreadCount > 0 && <span className="nx-tg-unread mono">{d.unreadCount}</span>}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* Right column: Telegram active conversation */}
      <section className={`nx-tg-chat ${activePeerId ? 'is-open' : ''}`}>
        {!activeDialog ? (
          <div className="nx-tg-center">
            <div style={{ textAlign: 'center', maxWidth: 340, display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'center' }}>
              <MessageCircle size={32} style={{ opacity: 0.45 }} />
              <h3 style={{ margin: 0, fontSize: 16 }}>Выберите чат Telegram</h3>
              <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-secondary)' }}>
                Здесь синхронизируются ваши личные чаты, группы, каналы и боты в реальном времени.
              </p>
            </div>
          </div>
        ) : (
          <>
            <header className="nx-tg-chat-head">
              <button
                type="button"
                className="nx-btn nx-btn-ghost nx-btn-sm nx-tg-back"
                onClick={() => setActivePeerId(null)}
              >
                ← Чаты
              </button>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="nx-tg-chat-title">
                  {activeDialog.type === 'group' && <Users size={14} />}
                  {activeDialog.type === 'bot' && <Bot size={14} />}
                  {activeDialog.type === 'channel' && <Radio size={14} />}
                  <span>{activeDialog.title}</span>
                </div>
                <div className="nx-tg-chat-sub mono">
                  {activeDialog.username ? `@${activeDialog.username}` : getTypeBadge(activeDialog.type) || 'Личный чат'}
                </div>
              </div>
              <button
                type="button"
                className="nx-btn nx-btn-ghost nx-btn-icon"
                title="Обновить сообщения"
                onClick={() => void loadMessages(activeDialog.id)}
              >
                <RefreshCw size={14} />
              </button>
            </header>

            {chatError && (
              <div className="nx-support-error" style={{ margin: '8px 14px 0' }} role="alert">
                {chatError}
              </div>
            )}

            <div className="nx-messages">
              {loadingMessages && messages.length === 0 ? (
                <div className="nx-tg-empty mono">Загрузка истории...</div>
              ) : (
                messages.map((m) => {
                  const mediaUrl = m.media ? resolveAssetUrl(m.media.url) : '';
                  return (
                    <div key={m.id} className={`nx-msg-row ${m.direction}`}>
                      <div className="nx-bubble">
                        {m.direction === 'in' && activeDialog.type !== 'user' && (
                          <div className="nx-msg-sender-name" style={{ fontSize: 11, fontWeight: 600, marginBottom: 3, opacity: 0.8 }}>
                            {m.senderName}
                          </div>
                        )}

                        {m.media?.kind === 'photo' && (
                          <img
                            src={mediaUrl}
                            alt={m.media.fileName || 'Фото'}
                            className="nx-media-img"
                            onClick={() => setLightboxUrl(mediaUrl)}
                          />
                        )}

                        {m.media?.kind === 'sticker' && (
                          <img src={mediaUrl} alt="Стикер" className="nx-sticker-img" />
                        )}

                        {m.media?.kind === 'video' && (
                          <video src={mediaUrl} controls playsInline className="nx-media-img" style={{ maxHeight: 280 }} />
                        )}

                        {m.media?.kind === 'voice' && (
                          <audio src={mediaUrl} controls style={{ maxWidth: 260, height: 34 }} />
                        )}

                        {m.media?.kind === 'document' && (
                          <div className="nx-doc-card">
                            <FileText size={16} />
                            <span style={{ flex: 1, fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {m.media.fileName || 'Документ'}
                            </span>
                            <a
                              href={resolveDownloadUrl(m.media.url)}
                              download={m.media.fileName || 'file'}
                              className="nx-btn nx-btn-sm"
                              style={{ textDecoration: 'none' }}
                            >
                              <Download size={12} />
                            </a>
                          </div>
                        )}

                        {m.text && <div className="nx-msg-text">{m.text}</div>}

                        <div className="nx-msg-footer">
                          <span className="nx-msg-footer-right">
                            <span className="nx-msg-meta">{m.timeLabel}</span>
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {activeDialog.type !== 'channel' && (
              <form className="nx-tg-composer" onSubmit={handleSendMessage}>
                <input
                  type="text"
                  placeholder={`Написать в ${activeDialog.title}...`}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  disabled={sending}
                />
                <button type="submit" className="nx-btn nx-btn-primary nx-btn-sm" disabled={sending || !draft.trim()}>
                  <Send size={13} />
                  <span>Отправить</span>
                </button>
              </form>
            )}
          </>
        )}
      </section>

      {lightboxUrl && (
        <div className="nx-tg-lightbox" onClick={() => setLightboxUrl(null)}>
          <button type="button" className="nx-tg-lightbox-close" aria-label="Закрыть">
            <X size={20} />
          </button>
          <img src={lightboxUrl} alt="Просмотр" onClick={(e) => e.stopPropagation()} />
        </div>
      )}
    </div>
  );
};
