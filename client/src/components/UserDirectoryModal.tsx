import React, { useEffect, useState } from 'react';
import { MessageSquarePlus, Search, Users, X } from 'lucide-react';
import { api } from '../api/client';
import type { Conversation, PublicUserProfile } from '../types';
import { UserAvatar } from './UserAvatar';

interface UserDirectoryModalProps {
  mode: 'direct' | 'group';
  organizationId?: string;
  onSelectConversation: (conv: Conversation) => void;
  onClose: () => void;
}

export const UserDirectoryModal: React.FC<UserDirectoryModalProps> = ({
  mode,
  organizationId,
  onSelectConversation,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [users, setUsers] = useState<PublicUserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [groupName, setGroupName] = useState('');
  const [groupDescription, setGroupDescription] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await api.searchUsers(query);
        if (!cancelled) {
          setUsers(res.users);
          setError('');
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Не удалось загрузить список пользователей.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 150);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  const handleOpenDirect = async (target: PublicUserProfile) => {
    setBusy(true);
    setError('');
    try {
      const res = await api.createDirectChat(target.id, organizationId);
      onSelectConversation(res.conversation);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось открыть чат.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (groupName.trim().length < 2) {
      setError('Введите название группы (минимум 2 символа).');
      return;
    }
    if (selectedIds.length === 0) {
      setError('Выберите хотя бы одного участника.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await api.createGroupChat(groupName.trim(), selectedIds, organizationId, groupDescription.trim() || undefined);
      onSelectConversation(res.conversation);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось создать группу.');
    } finally {
      setBusy(false);
    }
  };

  const toggleMember = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return (
    <div className="nx-modal-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="nx-modal" role="dialog" aria-modal="true" aria-label={mode === 'direct' ? 'Написать человеку' : 'Создать групповой чат'}>
        <div className="nx-modal-header">
          <h3 className="nx-modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {mode === 'direct' ? <MessageSquarePlus size={17} /> : <Users size={17} />}
            <span>{mode === 'direct' ? 'Написать человеку' : 'Новый групповой чат'}</span>
          </h3>
          <button type="button" className="nx-btn nx-btn-ghost nx-btn-icon" onClick={onClose} aria-label="Закрыть">
            <X size={16} />
          </button>
        </div>

        {error && <div className="nx-alert nx-alert-red">{error}</div>}

        {mode === 'group' && (
          <>
            <div className="nx-field">
              <label htmlFor="nx-group-name">Название группы</label>
              <input
                id="nx-group-name"
                className="nx-input"
                placeholder="Например: Команда проекта"
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                autoFocus
              />
            </div>
            <div className="nx-field">
              <label htmlFor="nx-group-desc">Описание (необязательно)</label>
              <input
                id="nx-group-desc"
                className="nx-input"
                placeholder="О чём этот чат..."
                value={groupDescription}
                onChange={(e) => setGroupDescription(e.target.value)}
                maxLength={300}
              />
            </div>
          </>
        )}

        <div className="nx-search-box">
          <Search size={14} className="nx-search-icon" />
          <input
            className="nx-input nx-input-search"
            placeholder="Поиск по имени или @username..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus={mode === 'direct'}
          />
        </div>

        <div className="nx-user-list">
          {loading ? (
            <div style={{ padding: 20, textAlign: 'center', color: 'var(--ink-muted)', fontSize: 13 }}>
              Поиск пользователей...
            </div>
          ) : users.length === 0 ? (
            <div style={{ padding: 20, textAlign: 'center', color: 'var(--ink-muted)', fontSize: 13 }}>
              Пользователи не найдены. Попросите собеседника зарегистрироваться в NEXUS.
            </div>
          ) : (
            users.map((u) => {
              const selected = selectedIds.includes(u.id);
              return (
                <button
                  key={u.id}
                  type="button"
                  className={`nx-user-result ${selected ? 'selected' : ''}`}
                  disabled={busy}
                  onClick={() => {
                    if (mode === 'direct') void handleOpenDirect(u);
                    else toggleMember(u.id);
                  }}
                >
                  <UserAvatar initials={u.avatarInitials} avatarUrl={u.avatarUrl} online={u.online} />
                  <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                    <div style={{ fontWeight: 600, fontSize: 13.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {u.name}
                    </div>
                    <div className="mono" style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                      {u.username ? `@${u.username}` : 'Пользователь NEXUS'}
                      {u.online ? ' · в сети' : ''}
                    </div>
                  </div>
                  {mode === 'group' && (
                    <input
                      type="checkbox"
                      checked={selected}
                      readOnly
                      tabIndex={-1}
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })
          )}
        </div>

        {mode === 'group' && (
          <div className="nx-modal-footer">
            <button type="button" className="nx-btn" onClick={onClose} disabled={busy}>
              Отмена
            </button>
            <button
              type="button"
              className="nx-btn nx-btn-primary"
              disabled={busy || groupName.trim().length < 2 || selectedIds.length === 0}
              onClick={(e) => void handleCreateGroup(e)}
            >
              {busy ? 'Создание...' : `Создать группу (${selectedIds.length + 1})`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
