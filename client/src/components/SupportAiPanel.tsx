import React, { useEffect, useRef, useState } from 'react';
import { Bot, CheckCircle2, Headphones, Send, Sparkles, AlertTriangle, ThumbsUp, ThumbsDown } from 'lucide-react';
import { api } from '../api/client';
import type { SupportAskResult, SupportHistoryItem, SupportStatus, SupportStoredMessage } from '../types';

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant' | 'operator';
  senderName?: string | null;
  text: string;
  meta?: Pick<
    SupportAskResult,
    'ticketId' | 'handledBy' | 'escalatedToTelegram' | 'telegramSent' | 'telegramConfigured' | 'escalationReason'
  > & {
    helpful?: boolean | null;
    feedbackPending?: boolean;
  };
}

const SESSION_STORAGE_KEY = 'nexus_support_session_id';

function getOrCreateSupportSessionId(): string {
  try {
    const existing = localStorage.getItem(SESSION_STORAGE_KEY);
    if (existing && existing.length >= 4) return existing;
    const created = `sess_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
    localStorage.setItem(SESSION_STORAGE_KEY, created);
    return created;
  } catch {
    return `sess_${Math.random().toString(36).slice(2, 12)}`;
  }
}

const WELCOME_TURN: ChatTurn = {
  id: 'welcome',
  role: 'assistant',
  text: 'Привет! Я помощник техподдержки NEXUS\nПодскажу по частым вопросам, а если дело сложное, сразу передам обращение оператору в Telegram',
};

const QUICK_PROMPTS = [
  'Как передать диалог коллеге?',
  'Какие лимиты на видео и файлы?',
  'Как создать свой стикер?',
  'Как сменить тему интерфейса?',
];

function mapStoredToTurns(items: SupportStoredMessage[]): ChatTurn[] {
  return items.map((m) => ({
    id: m.id,
    role: m.role,
    senderName: m.senderName,
    text: m.text,
    ...(m.role === 'assistant'
      ? {
          meta: {
            ticketId: m.ticketId,
            handledBy: (m.handledBy === 'gemini' || m.handledBy === 'faq_fallback' || m.handledBy === 'operator_escalation'
              ? m.handledBy
              : 'gemini') as SupportAskResult['handledBy'],
            escalatedToTelegram: Boolean(m.escalatedToTelegram),
            telegramSent: Boolean(m.telegramSent),
            telegramConfigured: true,
            helpful: m.helpful ?? null,
          },
        }
      : m.role === 'operator'
        ? {
            meta: {
              ticketId: m.ticketId,
              handledBy: 'operator_escalation',
              escalatedToTelegram: true,
              telegramSent: true,
              telegramConfigured: true,
            },
          }
        : {}),
  }));
}

export const SupportAiPanel: React.FC = () => {
  const [sessionId] = useState<string>(() => getOrCreateSupportSessionId());
  const [status, setStatus] = useState<SupportStatus | null>(null);
  const [messages, setMessages] = useState<ChatTurn[]>([WELCOME_TURN]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    api
      .getSupportStatus()
      .then((res) => {
        if (active) setStatus(res);
      })
      .catch(() => {});

    api
      .getSupportHistory(sessionId)
      .then((res) => {
        if (active && Array.isArray(res.messages) && res.messages.length > 0) {
          setMessages([WELCOME_TURN, ...mapStoredToTurns(res.messages)]);
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [sessionId]);

  // Real-time SSE stream + focus/visibility sync so operator replies from Telegram appear immediately without page reload
  useEffect(() => {
    let active = true;

    const syncHistory = () => {
      api
        .getSupportHistory(sessionId)
        .then((res) => {
          if (!active || !Array.isArray(res.messages) || res.messages.length === 0) return;
          const mapped = mapStoredToTurns(res.messages);
          setMessages((prev) => {
            // Only replace if server has new or updated messages (never drop optimistic in-flight user turn)
            const prevIds = new Set(prev.map((m) => m.id));
            const hasNew = mapped.some((m) => !prevIds.has(m.id));
            if (hasNew || mapped.length + 1 > prev.length) {
              return [WELCOME_TURN, ...mapped];
            }
            return prev;
          });
        })
        .catch(() => {});
    };

    const unsubscribeStream = api.subscribeSupportStream(sessionId, (incoming) => {
      if (!active) return;
      const [turn] = mapStoredToTurns([incoming]);
      if (!turn) return;
      setMessages((prev) => {
        if (prev.some((m) => m.id === turn.id)) return prev;
        return [...prev, turn];
      });
    });

    const handleResume = () => {
      if (document.visibilityState === 'visible') syncHistory();
    };
    window.addEventListener('focus', syncHistory);
    document.addEventListener('visibilitychange', handleResume);

    // Light safety-net poll every 6s in case a proxy drops an idle SSE stream
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') syncHistory();
    }, 6000);

    return () => {
      active = false;
      unsubscribeStream();
      window.removeEventListener('focus', syncHistory);
      document.removeEventListener('visibilitychange', handleResume);
      window.clearInterval(timer);
    };
  }, [sessionId]);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages, loading]);

  const sendQuestion = async (rawText: string, escalate = false) => {
    const question = rawText.trim();
    if (!question || loading) return;

    setError(null);
    const userTurn: ChatTurn = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: escalate ? `${question} (запрос оператора)` : question,
    };

    const history: SupportHistoryItem[] = messages
      .filter((m) => m.id !== 'welcome')
      .slice(-6)
      .map((m) => ({ role: m.role, text: m.text }));

    setMessages((prev) => [...prev, userTurn]);
    setDraft('');
    setLoading(true);

    try {
      const res = await api.askSupport({ sessionId, question, history, escalate });
      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: res.answer,
          meta: {
            ticketId: res.ticketId,
            handledBy: res.handledBy,
            escalatedToTelegram: res.escalatedToTelegram,
            telegramSent: res.telegramSent,
            telegramConfigured: res.telegramConfigured,
            escalationReason: res.escalationReason,
            helpful: null,
          },
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось получить ответ от техподдержки.');
    } finally {
      setLoading(false);
    }
  };

  const handleFeedback = async (turnId: string, ticketId: string, helpful: boolean) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === turnId && m.meta ? { ...m, meta: { ...m.meta, feedbackPending: true } } : m
      )
    );

    try {
      const res = await api.sendSupportFeedback({ ticketId, helpful });
      setMessages((prev) =>
        prev.map((m) =>
          m.id === turnId && m.meta
            ? {
                ...m,
                meta: {
                  ...m.meta,
                  helpful: res.helpful,
                  feedbackPending: false,
                  escalatedToTelegram: m.meta.escalatedToTelegram || res.escalatedToTelegram,
                  telegramSent: m.meta.telegramSent || res.telegramSent,
                },
              }
            : m
        )
      );
    } catch {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === turnId && m.meta ? { ...m, meta: { ...m.meta, feedbackPending: false } } : m
        )
      );
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendQuestion(draft, false);
  };

  const handleManualEscalate = () => {
    const lastUserText =
      draft.trim() ||
      [...messages].reverse().find((m) => m.role === 'user')?.text ||
      'Нужна помощь живого оператора техподдержки';
    void sendQuestion(lastUserText, true);
  };

  return (
    <div className="nx-support-panel" data-testid="support-ai-panel">
      <div className="nx-support-header">
        <div className="nx-support-header-title">
          <Bot size={16} className="nx-help-cap-icon" />
          <span>ИИ-ассистент техподдержки</span>
        </div>
        <div className="nx-support-badges mono">
          <span className={`nx-support-badge ${status?.aiMode === 'gemini' ? 'is-live' : ''}`}>
            <Sparkles size={11} />
            <span>{status?.aiMode === 'gemini' ? status.model : 'FAQ + ИИ'}</span>
          </span>
          <span className={`nx-support-badge ${status?.telegramConfigured ? 'is-live' : ''}`}>
            <Headphones size={11} />
            <span>
              {status?.telegramConfigured
                ? `Telegram: активен${status.operatorCount && status.operatorCount > 1 ? ` (${status.operatorCount} опер.)` : ''}`
                : 'Telegram: ожидает настройки'}
            </span>
          </span>
        </div>
      </div>

      <div className="nx-support-quick" role="group" aria-label="Частые вопросы">
        {QUICK_PROMPTS.map((prompt) => (
          <button
            key={prompt}
            type="button"
            className="nx-support-chip"
            disabled={loading}
            onClick={() => void sendQuestion(prompt, false)}
          >
            {prompt}
          </button>
        ))}
      </div>

      <div className="nx-support-messages" ref={listRef} aria-live="polite">
        {messages.map((turn) => (
          <div key={turn.id} className={`nx-support-msg is-${turn.role}`}>
            <div className="nx-support-msg-role mono">
              {turn.role === 'user'
                ? 'ВЫ'
                : turn.role === 'operator'
                  ? `ОПЕРАТОР · ${(turn.senderName || 'NEXUS SUPPORT').toUpperCase()}`
                  : 'NEXUS AI SUPPORT'}
            </div>
            <div className="nx-support-msg-text">{turn.text}</div>
            {turn.meta && turn.role === 'assistant' && (
              <div className="nx-support-msg-meta mono">
                <span>#{turn.meta.ticketId}</span>
                {turn.meta.escalatedToTelegram ? (
                  <span className={`nx-support-pill ${turn.meta.telegramSent ? 'is-escalated' : 'is-warn'}`}>
                    {turn.meta.telegramSent ? (
                      <>
                        <CheckCircle2 size={11} />
                        <span>Передано оператору в Telegram</span>
                      </>
                    ) : (
                      <>
                        <AlertTriangle size={11} />
                        <span>Требует оператора (Telegram не настроен)</span>
                      </>
                    )}
                  </span>
                ) : (
                  <span className="nx-support-pill is-ok">
                    <CheckCircle2 size={11} />
                    <span>Решено ИИ без эскалации</span>
                  </span>
                )}

                {turn.meta.helpful === null || turn.meta.helpful === undefined ? (
                  <span className="nx-support-feedback" role="group" aria-label="Оценка ответа">
                    <button
                      type="button"
                      className="nx-support-fb-btn"
                      disabled={turn.meta.feedbackPending}
                      onClick={() => void handleFeedback(turn.id, turn.meta!.ticketId, true)}
                      title="Ответ помог"
                    >
                      <ThumbsUp size={11} />
                    </button>
                    <button
                      type="button"
                      className="nx-support-fb-btn is-dislike"
                      disabled={turn.meta.feedbackPending}
                      onClick={() => void handleFeedback(turn.id, turn.meta!.ticketId, false)}
                      title="Не помогло — передать оператору в Telegram"
                    >
                      <ThumbsDown size={11} />
                    </button>
                  </span>
                ) : (
                  <span className="nx-support-fb-done">
                    {turn.meta.helpful ? '👍 Помогло' : '👎 Передано оператору'}
                  </span>
                )}
              </div>
            )}
            {turn.meta && turn.role === 'operator' && (
              <div className="nx-support-msg-meta mono">
                <span>#{turn.meta.ticketId}</span>
                <span className="nx-support-pill is-operator">
                  <Headphones size={11} />
                  <span>Ответ живого оператора из Telegram</span>
                </span>
              </div>
            )}
          </div>
        ))}
        {loading && (
          <div className="nx-support-msg is-assistant is-loading">
            <div className="nx-support-msg-role mono">NEXUS AI SUPPORT</div>
            <div className="nx-support-msg-text">Анализирую вопрос...</div>
          </div>
        )}
      </div>

      {error && (
        <div className="nx-support-error" role="alert">
          {error}
        </div>
      )}

      <form className="nx-support-form" onSubmit={handleSubmit}>
        <input
          type="text"
          className="nx-support-input"
          placeholder="Опишите вопрос или проблему..."
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          disabled={loading}
          maxLength={2000}
          aria-label="Вопрос в техподдержку"
        />
        <button
          type="button"
          className="nx-btn nx-btn-sm"
          onClick={handleManualEscalate}
          disabled={loading}
          title="Отправить обращение напрямую оператору в Telegram"
        >
          <Headphones size={13} />
          <span>Оператору в TG</span>
        </button>
        <button
          type="submit"
          className="nx-btn nx-btn-primary nx-btn-sm"
          disabled={loading || draft.trim().length < 2}
        >
          <Send size={13} />
          <span>Спросить</span>
        </button>
      </form>
    </div>
  );
};
