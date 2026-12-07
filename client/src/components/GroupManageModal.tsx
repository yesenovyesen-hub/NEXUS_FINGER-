import React, { useEffect, useState } from 'react';
import { LogOut, Search, UserPlus, Users, X } from 'lucide-react';
import { api } from '../api/client';
import type { ChatParticipant, Conversation, PublicUserProfile } from '../types';
import { UserAvatar } from './UserAvatar';

interface GroupManageModalProps {
  conversation: Conversation;
  onUpdated: (conv: Conversation) => void;
  onLeft: () => void;
  onClose: () => void;
}

export const GroupManageModal: React.FC<GroupManageModalProps> = ({
  conversation,
  onUpdated,
  onLeft,
  onClose,
}) => {
  const [participants, setParticipants] = useState<ChatParticipant[]>([]);
  const [loading, setLoading] = useState(true);
  const [groupName, setGroupName] = useState(conversation.name);
  const [search, setSearch] = useState('');
  const [candidates, setCandidates] = useState<PublicUserProfile[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const loadParticipants = async () => {
    setLoading(true);
    try {
      const res = await api.getChatParticipants(conversation.id);
      setParticipants(res.participants);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось загрузить участников.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadParticipants();
  }, [conversation.id]);

  useEffect(() => {
    const q = search.trim();
    if (!q) {
      setCandidates([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const res = await api.searchUsers(q);
        const existing = new Set(participants.map((p) => p.id));
        if (!cancelled) {
          setCandidates(res.users.filter((u) => !existing.has(u.id)));
        }
      } catch {
        if (!cancelled) setCandidates([]);
      }
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [search, participants]);

  const handleRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (groupName.trim().length < 2 || groupName.trim() === conversation.name) return;
    setBusy(true);
    setError('');
    try {
      const res = await api.updateConversation(conversation.id, { name: groupName.trim() });
      onUpdated(res.conversation);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось переименовать группу.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddUser = async (userId: string) => {
    setBusy(true);
    setError('');
    try {
      const res = await api.addChatParticipants(conversation.id, [userId]);
      onUpdated(res.conversation);
      setSearch('');
      setCandidates([]);
      await loadParticipants();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось добавить участника.');
    } finally {
      setBusy(false);
    }
  };

  const handleLeave = async () => {
    setBusy(true);
    setError('');
    try {
      await api.leaveGroupChat(conversation.id);
      onLeft();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось выйти из группы.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="nx-modal-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="nx-modal" role="dialog" aria-modal="true" aria-label="Управление группой">
        <div className="nx-modal-header">
          <h3 className="nx-modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Users size={17} />
            <span>Группа ({participants.length})</span>
          </h3>
          <button type="button" className="nx-btn nx-btn-ghost nx-btn-icon" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {error && <div className="nx-alert nx-alert-red">{error}</div>}

        <form onSubmit={handleRename} style={{ display: 'flex', gap: 8 }}>
          <input
            className="nx-input"
            value={groupName}
            onChange={(e) => setGroupName(e.target.value)}
            placeholder="Название группы"
            minLength={2}
            maxLength={80}
          />
          {groupName.trim() !== conversation.name && groupName.trim().length >= 2 && (
            <button type="submit" className="nx-btn nx-btn-primary nx-btn-sm" disabled={busy}>
              Сохранить
            </button>
          )}
        </form>

        <div>
          <div className="nx-section-label">Добавить участника по @username</div>
          <div className="nx-search-box">
            <Search size={14} className="nx-search-icon" />
            <input
              className="nx-input nx-input-search"
              placeholder="Найти человека..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          {candidates.length > 0 && (
            <div className="nx-user-list" style={{ marginTop: 6, maxHeight: 160 }}>
              {candidates.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  className="nx-user-result"
                  disabled={busy}
                  onClick={() => void handleAddUser(u.id)}
                >
                  <UserAvatar initials={u.avatarInitials} avatarUrl={u.avatarUrl} online={u.online} size={32} />
                  <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>{u.name}</div>
                    <div className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                      {u.username ? `@${u.username}` : 'Пользователь NEXUS'}
                    </div>
                  </div>
                  <UserPlus size={15} />
                </button>
              ))}
            </div>
          )}
        </div>

        <div>
          <div className="nx-section-label">Участники</div>
          <div className="nx-user-list" style={{ maxHeight: 220 }}>
            {loading ? (
              <div style={{ padding: 14, textAlign: 'center', fontSize: 12.5, color: 'var(--ink-muted)' }}>
                Загрузка...
              </div>
            ) : (
              participants.map((p) => (
                <div key={p.id} className="nx-user-result" style={{ cursor: 'default' }}>
                  <UserAvatar initials={p.avatarInitials} avatarUrl={p.avatarUrl} online={p.online} size={34} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>{p.name}</div>
                    <div className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                      {p.username ? `@${p.username}` : 'Участник'}
                      {p.online ? ' · в сети' : ''}
                    </div>
                  </div>
                  {p.isOwner && <span className="nx-chip">Создатель</span>}
                </div>
              ))
            )}
          </div>
        </div>

        <div className="nx-modal-footer">
          <button type="button" className="nx-btn nx-btn-danger" disabled={busy} onClick={() => void handleLeave()}>
            <LogOut size={14} />
            <span>Выйти из группы</span>
          </button>
          <button type="button" className="nx-btn" onClick={onClose}>
            Закрыть
          </button>
        </div>
      </div>
    </div>
  );
};
