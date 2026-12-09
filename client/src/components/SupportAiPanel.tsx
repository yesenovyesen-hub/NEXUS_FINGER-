import React, { useEffect, useRef, useState } from 'react';
import { Bot, CheckCircle2, Headphones, Send, Sparkles, AlertTriangle } from 'lucide-react';
import { api } from '../api/client';
import type { SupportAskResult, SupportHistoryItem, SupportStatus } from '../types';

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  meta?: Pick<
    SupportAskResult,
    'ticketId' | 'handledBy' | 'escalatedToTelegram' | 'telegramSent' | 'telegramConfigured' | 'escalationReason'
  >;
}

const QUICK_PROMPTS = [
  'Как передать диалог коллеге?',
  'Какие лимиты на видео и файлы?',
  'Как создать свой стикер?',
  'Как сменить тему интерфейса?',
];

export const SupportAiPanel: React.FC = () => {
  const [status, setStatus] = useState<SupportStatus | null>(null);
  const [messages, setMessages] = useState<ChatTurn[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Привет! Я ИИ-помощник техподдержки NEXUS. Отвечу на частые вопросы по платформе, а если ситуация сложная — сразу передам обращение оператору в Telegram.',
    },
  ]);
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
      .catch(() => {
        // Non-fatal: panel remains usable even if status endpoint fails
      });
    return () => {
      active = false;
    };
  }, []);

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
      const res = await api.askSupport({ question, history, escalate });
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
          },
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось получить ответ от техподдержки.');
    } finally {
      setLoading(false);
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
            <span>{status?.telegramConfigured ? 'Telegram: активен' : 'Telegram: ожидает настройки'}</span>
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
              {turn.role === 'user' ? 'ВЫ' : 'NEXUS AI SUPPORT'}
            </div>
            <div className="nx-support-msg-text">{turn.text}</div>
            {turn.meta && (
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
