import React, { useEffect, useState } from 'react';
import {
  Camera,
  Copy,
  Link2,
  LogOut,
  MessageSquare,
  RefreshCw,
  Search,
  Shield,
  ShieldOff,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import type { ChatParticipant, Conversation, PublicUserProfile } from '../types';
import { UserAvatar } from './UserAvatar';

interface GroupManageModalProps {
  conversation: Conversation;
  currentUserId: string;
  onUpdated: (conv: Conversation) => void;
  onOpenDirect: (targetUserId: string) => Promise<void>;
  onLeft: () => void;
  onClose: () => void;
  onNotify: (text: string, tone?: 'info' | 'success' | 'error' | 'amber') => void;
}

function getInitials(name: string): string {
  const clean = name.replace(/^Группа:\s*/i, '').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase() || 'ГР';
}

export const GroupManageModal: React.FC<GroupManageModalProps> = ({
  conversation,
  currentUserId,
  onUpdated,
  onOpenDirect,
  onLeft,
  onClose,
  onNotify,
}) => {
  const [participants, setParticipants] = useState<ChatParticipant[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [isOwner, setIsOwner] = useState(false);
  const [inviteCode, setInviteCode] = useState<string | null>(conversation.inviteCode ?? null);
  const [loading, setLoading] = useState(true);
  const [groupName, setGroupName] = useState(conversation.name);
  const [description, setDescription] = useState(conversation.description || '');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(conversation.avatarUrl ?? null);
  const [search, setSearch] = useState('');
  const [candidates, setCandidates] = useState<PublicUserProfile[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const loadParticipants = async () => {
    setLoading(true);
    try {
      const res = await api.getChatParticipants(conversation.id);
      setParticipants(res.participants);
      setCanManage(res.canManage);
      setIsOwner(res.isOwner);
      if (res.inviteCode) setInviteCode(res.inviteCode);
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

  const infoDirty =
    groupName.trim() !== conversation.name ||
    description.trim() !== (conversation.description || '').trim();

  const handleSaveInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (groupName.trim().length < 2 || !infoDirty) return;
    setBusy(true);
    setError('');
    try {
      const res = await api.updateConversation(conversation.id, {
        name: groupName.trim(),
        description: description.trim(),
      });
      onUpdated(res.conversation);
      onNotify('Данные группы обновлены.', 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сохранить настройки группы.');
    } finally {
      setBusy(false);
    }
  };

  const handleUploadAvatar = async (file: File) => {
    setBusy(true);
    setError('');
    try {
      const res = await api.uploadGroupAvatar(conversation.id, file);
      setAvatarUrl(res.conversation.avatarUrl ?? null);
      onUpdated(res.conversation);
      onNotify('Фото группы обновлено.', 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось загрузить фото группы.');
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

  const handleRemoveUser = async (target: ChatParticipant) => {
    setBusy(true);
    setError('');
    try {
      const res = await api.removeGroupParticipant(conversation.id, target.id);
      onUpdated(res.conversation);
      await loadParticipants();
      onNotify(`${target.name} исключён(а) из группы.`, 'info');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось исключить участника.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleAdmin = async (target: ChatParticipant) => {
    setBusy(true);
    setError('');
    try {
      const nextAdmin = !target.isAdmin;
      const res = await api.setGroupParticipantRole(conversation.id, target.id, nextAdmin);
      onUpdated(res.conversation);
      await loadParticipants();
      onNotify(nextAdmin ? `${target.name} теперь админ.` : `${target.name} больше не админ.`, 'info');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось изменить роль.');
    } finally {
      setBusy(false);
    }
  };

  const handleCopyInvite = async (rotate = false) => {
    setBusy(true);
    setError('');
    try {
      const res = await api.getGroupInviteLink(conversation.id, rotate);
      setInviteCode(res.inviteCode);
      const url = `${window.location.origin}/?join=${encodeURIComponent(res.inviteCode)}`;
      await navigator.clipboard?.writeText(url).catch(() => {});
      onNotify(rotate ? 'Ссылка-приглашение обновлена и скопирована.' : 'Ссылка-приглашение скопирована!', 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось получить ссылку.');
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

  const onlineCount = participants.filter((p) => p.online).length;
  const inviteUrl = inviteCode ? `${window.location.origin}/?join=${inviteCode}` : '';

  return (
    <div className="nx-modal-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="nx-modal" role="dialog" aria-modal="true" aria-label="Управление группой">
        <div className="nx-modal-header">
          <h3 className="nx-modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Users size={17} />
            <span>
              Группа · {participants.length} уч.{onlineCount > 0 ? ` (${onlineCount} в сети)` : ''}
            </span>
          </h3>
          <button type="button" className="nx-btn nx-btn-ghost nx-btn-icon" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {error && <div className="nx-alert nx-alert-red">{error}</div>}

        {/* Group Avatar + Name + Description */}
        <form onSubmit={handleSaveInfo} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <label style={{ position: 'relative', cursor: 'pointer', flex: 'none' }} title="Сменить фото группы">
              <UserAvatar initials={getInitials(groupName)} avatarUrl={avatarUrl} isGroup size={52} fontSize={16} />
              <span className="nx-avatar-edit-badge">
                <Camera size={11} />
              </span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                style={{ display: 'none' }}
                disabled={busy}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void handleUploadAvatar(f);
                }}
              />
            </label>
            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <input
                className="nx-input"
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder="Название группы"
                minLength={2}
                maxLength={80}
              />
              <input
                className="nx-input"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Описание группы (необязательно)"
                maxLength={300}
              />
            </div>
          </div>
          {infoDirty && groupName.trim().length >= 2 && (
            <button type="submit" className="nx-btn nx-btn-primary nx-btn-sm" disabled={busy}>
              Сохранить название и описание
            </button>
          )}
        </form>

        {/* Invite Link */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '8px 10px',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--border)',
            background: 'var(--bg-soft)',
          }}
        >
          <Link2 size={15} style={{ flex: 'none', color: 'var(--ink-muted)' }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 12, fontWeight: 600 }}>Ссылка-приглашение</div>
            <div className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {inviteUrl || 'Нажмите, чтобы создать ссылку'}
            </div>
          </div>
          <button
            type="button"
            className="nx-btn nx-btn-sm"
            disabled={busy}
            onClick={() => void handleCopyInvite(false)}
            title="Скопировать ссылку"
          >
            <Copy size={13} />
            <span>Копировать</span>
          </button>
          {canManage && inviteCode && (
            <button
              type="button"
              className="nx-btn nx-btn-ghost nx-btn-icon"
              style={{ width: 30, height: 30 }}
              disabled={busy}
              onClick={() => void handleCopyInvite(true)}
              title="Обновить ссылку (старая перестанет работать)"
            >
              <RefreshCw size={13} />
            </button>
          )}
        </div>

        {/* Add member by search */}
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
            <div className="nx-user-list" style={{ marginTop: 6, maxHeight: 150 }}>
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

        {/* Participant list */}
        <div>
          <div className="nx-section-label">Участники ({participants.length})</div>
          <div className="nx-user-list" style={{ maxHeight: 230 }}>
            {loading ? (
              <div style={{ padding: 14, textAlign: 'center', fontSize: 12.5, color: 'var(--ink-muted)' }}>
                Загрузка...
              </div>
            ) : (
              participants.map((p) => {
                const isSelf = p.id === currentUserId;
                return (
                  <div key={p.id} className="nx-user-result" style={{ cursor: 'default' }}>
                    <UserAvatar initials={p.avatarInitials} avatarUrl={p.avatarUrl} online={p.online} size={34} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {p.name}{isSelf ? ' (вы)' : ''}
                        </span>
                        {p.isOwner && <span className="nx-chip amber">Создатель</span>}
                        {!p.isOwner && p.isAdmin && <span className="nx-chip">Админ</span>}
                      </div>
                      <div className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                        {p.username ? `@${p.username}` : 'Участник'}
                        {p.online ? ' · в сети' : ''}
                      </div>
                    </div>

                    {!isSelf && (
                      <div style={{ display: 'flex', gap: 4, flex: 'none' }}>
                        <button
                          type="button"
                          className="nx-btn nx-btn-ghost nx-btn-icon"
                          style={{ width: 30, height: 30 }}
                          disabled={busy}
                          title="Написать лично"
                          onClick={() => {
                            void onOpenDirect(p.id).then(onClose);
                          }}
                        >
                          <MessageSquare size={14} />
                        </button>
                        {isOwner && !p.isOwner && (
                          <button
                            type="button"
                            className="nx-btn nx-btn-ghost nx-btn-icon"
                            style={{ width: 30, height: 30 }}
                            disabled={busy}
                            title={p.isAdmin ? 'Снять роль админа' : 'Назначить админом'}
                            onClick={() => void handleToggleAdmin(p)}
                          >
                            {p.isAdmin ? <ShieldOff size={14} /> : <Shield size={14} />}
                          </button>
                        )}
                        {canManage && !p.isOwner && (
                          <button
                            type="button"
                            className="nx-btn nx-btn-ghost nx-btn-icon"
                            style={{ width: 30, height: 30, color: 'var(--signal-red)' }}
                            disabled={busy}
                            title="Исключить из группы"
                            onClick={() => void handleRemoveUser(p)}
                          >
                            <UserMinus size={14} />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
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
