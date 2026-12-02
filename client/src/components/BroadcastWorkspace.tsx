import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Megaphone, Paperclip, Search, Send, ShieldAlert, X } from 'lucide-react';
import type { Broadcast, Conversation, MediaAttachment, Organization, WhatsAppStatus } from '../types';

interface BroadcastWorkspaceProps {
  organizations: Organization[];
  activeOrgId: string;
  conversations: Conversation[];
  broadcasts: Broadcast[];
  whatsappStatus: WhatsAppStatus | null;
  onSelectOrg: (orgId: string) => void;
  onUploadAttachment: (file: File) => Promise<MediaAttachment | null>;
  onSendBroadcast: (payload: {
    text: string;
    recipientConversationIds: string[];
    templateName?: string;
    attachmentId?: string | null;
    confirmed: true;
    policyAccepted: true;
  }) => Promise<void>;
}

type RecipientFilter = 'all' | 'students' | 'parents' | 'groups' | 'need';

export const BroadcastWorkspace: React.FC<BroadcastWorkspaceProps> = ({
  organizations,
  activeOrgId,
  conversations,
  broadcasts,
  whatsappStatus,
  onSelectOrg,
  onUploadAttachment,
  onSendBroadcast,
}) => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<RecipientFilter>('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [templateName, setTemplateName] = useState('');
  const [attachment, setAttachment] = useState<MediaAttachment | null>(null);
  const [policyAccepted, setPolicyAccepted] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  const filteredRecipients = useMemo(() => {
    const q = search.trim().toLowerCase();
    return conversations.filter((c) => {
      if (filter === 'students' && c.kind !== 'Студент') return false;
      if (filter === 'parents' && c.kind !== 'Родитель') return false;
      if (filter === 'groups' && !c.isGroup) return false;
      if (filter === 'need' && !(c.status === 'open' && (c.tags.includes('Ответить') || c.unreadCount > 0))) return false;
      if (q && !(c.name + ' ' + c.phone + ' ' + c.kind).toLowerCase().includes(q)) return false;
      return true;
    });
  }, [conversations, filter, search]);

  const toggleId = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleAllVisible = () => {
    const visibleIds = filteredRecipients.map((c) => c.id);
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !visibleIds.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

  const openConfirm = () => {
    setError('');
    if (!selectedIds.length) {
      setError('Выберите хотя бы одного получателя.');
      return;
    }
    if (!text.trim()) {
      setError('Введите текст сообщения рассылки.');
      return;
    }
    if (!policyAccepted) {
      setError('Подтвердите соответствие правилам WhatsApp Business и согласие получателей.');
      return;
    }
    setConfirmOpen(true);
  };

  const executeSend = async () => {
    setSending(true);
    setError('');
    try {
      await onSendBroadcast({
        text: text.trim(),
        recipientConversationIds: selectedIds,
        templateName: templateName.trim() || undefined,
        attachmentId: attachment?.id || null,
        confirmed: true,
        policyAccepted: true,
      });
      setConfirmOpen(false);
      setText('');
      setAttachment(null);
      setSelectedIds([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка отправки рассылки.');
      setConfirmOpen(false);
    } finally {
      setSending(false);
    }
  };

  const activeOrg = organizations.find((o) => o.id === activeOrgId);
  const isSimulated = !whatsappStatus || whatsappStatus.mode === 'dev_simulated';

  return (
    <div className="nx-broadcast-page">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Megaphone size={18} />
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>Рассылки</h2>
            <span className={`nx-chip ${isSimulated ? 'amber' : 'green'}`}>
              {isSimulated ? 'Локальный режим (симуляция)' : 'WhatsApp Cloud API (Live)'}
            </span>
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', marginTop: 3 }}>
            Отдельный модуль массовых уведомлений — изолирован от обычного окна переписки.
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>Организация:</span>
          <select
            className="nx-input"
            style={{ width: 'auto', minWidth: 190 }}
            value={activeOrgId}
            onChange={(e) => {
              onSelectOrg(e.target.value);
              setSelectedIds([]);
            }}
          >
            {organizations.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {isSimulated && (
        <div className="nx-alert nx-alert-amber">
          <ShieldAlert size={16} style={{ flex: 'none', marginTop: 1 }} />
          <span>
            <b>Режим локальной разработки:</b> ключи официального WhatsApp Business Platform не заданы. Рассылки
            фиксируются в локальной БД со статусом <code>local_simulated</code> и не отправляются реальным абонентам.
          </span>
        </div>
      )}

      {error && <div className="nx-alert nx-alert-red">{error}</div>}

      <div className="nx-bc-grid">
        {/* Left: Recipient selection */}
        <div className="nx-card">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span style={{ fontWeight: 600 }}>Получатели ({activeOrg?.name})</span>
            <span className="mono" style={{ fontSize: 12, fontWeight: 600 }}>
              Выбрано: {selectedIds.length}
            </span>
          </div>

          <div className="nx-search-box">
            <Search size={14} className="nx-search-icon" />
            <input
              className="nx-input nx-input-search"
              placeholder="Поиск контакта, телефона..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
            {(
              [
                ['all', 'Все'],
                ['students', 'Студенты'],
                ['parents', 'Родители'],
                ['groups', 'Группы'],
                ['need', 'Нужно ответить'],
              ] as Array<[RecipientFilter, string]>
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                className={`nx-btn nx-btn-sm ${filter === k ? 'nx-btn-primary' : ''}`}
                onClick={() => setFilter(k)}
              >
                {label}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}>
            <button type="button" className="nx-btn nx-btn-ghost nx-btn-sm" onClick={toggleAllVisible}>
              Выбрать / снять видимые ({filteredRecipients.length})
            </button>
            {selectedIds.length > 0 && (
              <button type="button" className="nx-btn nx-btn-ghost nx-btn-sm" onClick={() => setSelectedIds([])}>
                Очистить выбор
              </button>
            )}
          </div>

          <div className="nx-bc-recipients">
            {filteredRecipients.length === 0 ? (
              <div style={{ padding: 20, textAlign: 'center', color: 'var(--ink-muted)', fontSize: 12.5 }}>
                Нет контактов по выбранному фильтру.
              </div>
            ) : (
              filteredRecipients.map((c) => (
                <label key={c.id} className="nx-bc-recipient-row">
                  <input
                    type="checkbox"
                    checked={selectedIds.includes(c.id)}
                    onChange={() => toggleId(c.id)}
                  />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 500, fontSize: 13 }}>{c.name}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                      {[c.kind, c.phone, c.isGroup ? `Участников: ${c.memberCount}` : ''].filter(Boolean).join(' · ') || 'Контакт'}
                    </div>
                  </div>
                </label>
              ))
            )}
          </div>
        </div>

        {/* Right: Compose & Preview */}
        <div className="nx-card">
          <div style={{ fontWeight: 600 }}>Сообщение рассылки</div>

          <div className="nx-field">
            <label>Утверждённый шаблон WhatsApp (для Live-режима)</label>
            <input
              className="nx-input"
              placeholder="Например: schedule_update_ru (необязательно в симуляции)"
              value={templateName}
              onChange={(e) => setTemplateName(e.target.value)}
            />
          </div>

          <div className="nx-field">
            <label>Текст сообщения</label>
            <textarea
              className="nx-textarea"
              rows={5}
              placeholder="Введите текст рассылки для выбранных контактов..."
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <label className="nx-btn nx-btn-sm" style={{ cursor: 'pointer' }}>
              <Paperclip size={13} />
              <span>Прикрепить файл / фото / видео (до 20с)</span>
              <input
                type="file"
                accept="image/*,video/mp4,video/webm,.pdf,.doc,.docx,.xls,.xlsx"
                hidden
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (!f) return;
                  const uploaded = await onUploadAttachment(f);
                  if (uploaded) setAttachment(uploaded);
                }}
              />
            </label>
            {attachment && (
              <span className="nx-chip">
                {attachment.fileName}
                <button type="button" onClick={() => setAttachment(null)} aria-label="Убрать вложение">
                  <X size={12} />
                </button>
              </span>
            )}
          </div>

          {/* Message Preview */}
          <div style={{ background: 'var(--bg-chat)', border: '1px solid var(--border)', borderRadius: 8, padding: 12 }}>
            <div className="nx-section-label">Предпросмотр сообщения</div>
            <div
              style={{
                background: 'var(--bubble-out)',
                color: 'var(--bubble-out-ink)',
                borderRadius: 10,
                padding: '9px 12px',
                fontSize: 13.5,
                whiteSpace: 'pre-wrap',
                minHeight: 42,
              }}
            >
              {attachment && (
                <div style={{ fontSize: 11.5, opacity: 0.8, marginBottom: 4 }}>
                  📎 {attachment.fileName}
                  {attachment.durationSeconds ? ` (${Math.round(attachment.durationSeconds)}с)` : ''}
                </div>
              )}
              {text.trim() || <span style={{ opacity: 0.5 }}>Текст рассылки появится здесь...</span>}
            </div>
          </div>

          <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 12.5, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={policyAccepted}
              onChange={(e) => setPolicyAccepted(e.target.checked)}
              style={{ marginTop: 2 }}
            />
            <span>
              Подтверждаю наличие согласия получателей (opt-in) и соблюдение правил WhatsApp Business Platform.
            </span>
          </label>

          <button type="button" className="nx-btn nx-btn-primary" onClick={openConfirm} disabled={!selectedIds.length || !text.trim()}>
            <Send size={14} />
            <span>Перейти к подтверждению ({selectedIds.length})</span>
          </button>
        </div>
      </div>

      {/* Broadcast History */}
      <div className="nx-card">
        <div style={{ fontWeight: 600 }}>История рассылок ({broadcasts.length})</div>
        {broadcasts.length === 0 ? (
          <div style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
            В этой организации рассылок пока не выполнялось.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {broadcasts.map((bc) => (
              <div
                key={bc.id}
                style={{
                  border: '1px solid var(--border)',
                  borderRadius: 8,
                  padding: '10px 12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <CheckCircle2 size={14} style={{ color: 'var(--signal-green)' }} />
                    <span style={{ fontWeight: 600, fontSize: 13 }}>Получателей: {bc.recipientCount}</span>
                    <span className={`nx-chip ${bc.mode === 'dev_simulated' ? 'amber' : 'green'}`}>
                      {bc.mode === 'dev_simulated' ? 'Симуляция (local)' : 'Live API'}
                    </span>
                  </div>
                  <span className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                    {bc.createdByName} · {new Date(bc.createdAt).toLocaleString('ru-RU')}
                  </span>
                </div>
                <div style={{ fontSize: 13, whiteSpace: 'pre-wrap' }}>{bc.text}</div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {bc.recipients.slice(0, 6).map((r) => (
                    <span key={r.id} className="nx-chip">
                      {r.contactName}: {r.status === 'local_simulated' ? 'симуляция' : r.status}
                    </span>
                  ))}
                  {bc.recipients.length > 6 && <span className="nx-chip">+{bc.recipients.length - 6}</span>}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Explicit Confirmation Modal */}
      {confirmOpen && (
        <div className="nx-modal-backdrop" onClick={(e) => e.target === e.currentTarget && setConfirmOpen(false)}>
          <div className="nx-modal" role="dialog" aria-modal="true" aria-label="Подтверждение рассылки">
            <div className="nx-modal-header">
              <h3 className="nx-modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <AlertTriangle size={18} style={{ color: 'var(--signal-amber)' }} />
                <span>Подтвердите отправку рассылки</span>
              </h3>
              <button type="button" className="nx-btn nx-btn-ghost nx-btn-icon" onClick={() => setConfirmOpen(false)}>
                <X size={16} />
              </button>
            </div>
            <div style={{ fontSize: 13.5 }}>
              Вы собираетесь отправить сообщение <b>{selectedIds.length}</b> получателям в организации{' '}
              <b>{activeOrg?.name}</b> ({isSimulated ? 'локальная симуляция' : 'реальная доставка WhatsApp'}).
            </div>
            <div style={{ padding: 10, borderRadius: 6, background: 'var(--bg-soft)', fontSize: 13, whiteSpace: 'pre-wrap' }}>
              {text}
            </div>
            <div className="nx-modal-footer">
              <button type="button" className="nx-btn" onClick={() => setConfirmOpen(false)} disabled={sending}>
                Отмена
              </button>
              <button type="button" className="nx-btn nx-btn-primary" onClick={executeSend} disabled={sending}>
                {sending ? 'Отправка...' : `Подтвердить и отправить (${selectedIds.length})`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
