import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { CheckCircle2, Copy, Download, Forward, Pencil, Pin, Plus, Reply, Trash2, Users } from 'lucide-react';
import type { Message } from '../types';
import { resolveDownloadUrl } from '../api/client';
import { isCircleAttachment } from '../utils/circleMedia';

export interface MessageContextMenuState {
  message: Message;
  x: number;
  y: number;
}

interface MessageContextMenuProps {
  state: MessageContextMenuState;
  currentUserId: string;
  isAdmin: boolean;
  quickReactions: string[];
  onClose: () => void;
  onReact: (message: Message, emoji: string) => void;
  onMoreReactions: (messageId: string) => void;
  onShowReactors: (messageId: string) => void;
  onReply: (message: Message) => void;
  onEdit: (message: Message) => void;
  onCopy: (text: string) => void;
  onTogglePin: (message: Message) => void;
  onForward: (message: Message) => void;
  onSelect?: (message: Message) => void;
  isSelected?: boolean;
  onDelete: (message: Message) => void;
}

export const MessageContextMenu: React.FC<MessageContextMenuProps> = ({
  state,
  currentUserId,
  isAdmin,
  quickReactions,
  onClose,
  onReact,
  onMoreReactions,
  onShowReactors,
  onReply,
  onEdit,
  onCopy,
  onTogglePin,
  onForward,
  onSelect,
  isSelected,
  onDelete,
}) => {
  const { message, x, y } = state;
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; origin: string }>({
    left: x,
    top: y,
    origin: 'top left',
  });

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pad = 12;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let left = x;
    let originX = 'left';
    if (left + rect.width > vw - pad) {
      left = Math.max(pad, x - rect.width);
      originX = 'right';
    }
    left = Math.max(pad, Math.min(left, vw - rect.width - pad));

    let top = y;
    let originY = 'top';
    if (top + rect.height > vh - pad) {
      top = Math.max(pad, y - rect.height);
      originY = 'bottom';
    }
    top = Math.max(pad, Math.min(top, vh - rect.height - pad));

    setPos({ left, top, origin: `${originY} ${originX}` });
  }, [x, y, message.id]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    const onScrollOrResize = () => onClose();
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [onClose]);

  const ownEmoji = message.reactions?.find((r) => r.userId === currentUserId)?.emoji;
  const isCircleAtt = isCircleAttachment(message.attachment);
  const canEdit = message.senderUserId === currentUserId && Boolean(message.text);
  const canDelete = message.senderUserId === currentUserId || isAdmin;
  const canDownload = Boolean(
    message.attachment &&
      !isCircleAtt &&
      message.attachment.kind !== 'video' &&
      !message.attachment.url.startsWith('data:')
  );
  const hasReactions = Boolean(message.reactions?.length);

  return (
    <div
      className="nx-ctx-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div
        ref={menuRef}
        className="nx-ctx-menu"
        role="menu"
        aria-label="Действия с сообщением"
        style={{
          left: pos.left,
          top: pos.top,
          transformOrigin: pos.origin,
        }}
      >
        {/* Quick reactions strip */}
        <div className="nx-ctx-reactions" role="group" aria-label="Быстрые реакции">
          {quickReactions.map((emoji) => (
            <button
              key={emoji}
              type="button"
              className="nx-ctx-react-btn"
              aria-label={`Реакция ${emoji}`}
              aria-pressed={ownEmoji === emoji}
              onClick={() => {
                onReact(message, emoji);
                onClose();
              }}
            >
              {emoji}
            </button>
          ))}
          <button
            type="button"
            className="nx-ctx-react-btn nx-ctx-react-more"
            aria-label="Все эмодзи"
            title="Все эмодзи"
            onClick={() => {
              onClose();
              onMoreReactions(message.id);
            }}
          >
            <Plus size={14} />
          </button>
        </div>

        <div className="nx-ctx-divider" />

        {/* Message actions */}
        <div className="nx-ctx-list">
          <button
            type="button"
            role="menuitem"
            className="nx-ctx-item"
            onClick={() => {
              onClose();
              onReply(message);
            }}
          >
            <Reply size={14} />
            <span>Ответить</span>
          </button>

          {canEdit && (
            <button
              type="button"
              role="menuitem"
              className="nx-ctx-item"
              onClick={() => {
                onClose();
                onEdit(message);
              }}
            >
              <Pencil size={14} />
              <span>Изменить</span>
            </button>
          )}

          {message.text && (
            <button
              type="button"
              role="menuitem"
              className="nx-ctx-item"
              onClick={() => {
                onClose();
                onCopy(message.text);
              }}
            >
              <Copy size={14} />
              <span>Копировать</span>
            </button>
          )}

          <button
            type="button"
            role="menuitem"
            className="nx-ctx-item"
            onClick={() => {
              onClose();
              onTogglePin(message);
            }}
          >
            <Pin size={14} />
            <span>{message.pinned ? 'Открепить' : 'Закрепить'}</span>
          </button>

          <button
            type="button"
            role="menuitem"
            className="nx-ctx-item"
            onClick={() => {
              onClose();
              onForward(message);
            }}
          >
            <Forward size={14} />
            <span>Переслать</span>
          </button>

          {onSelect && (
            <button
              type="button"
              role="menuitem"
              className="nx-ctx-item"
              onClick={() => {
                onClose();
                onSelect(message);
              }}
            >
              <CheckCircle2 size={14} />
              <span>{isSelected ? 'Снять выделение' : 'Выбрать'}</span>
            </button>
          )}

          {hasReactions && (
            <button
              type="button"
              role="menuitem"
              className="nx-ctx-item"
              onClick={() => {
                onClose();
                onShowReactors(message.id);
              }}
            >
              <Users size={14} />
              <span>Кто отреагировал</span>
            </button>
          )}

          {canDownload && message.attachment && (
            <a
              href={resolveDownloadUrl(message.attachment.url)}
              download={message.attachment.fileName}
              role="menuitem"
              className="nx-ctx-item"
              style={{ textDecoration: 'none' }}
              onClick={onClose}
            >
              <Download size={14} />
              <span>Скачать</span>
            </a>
          )}

          {canDelete && (
            <>
              <div className="nx-ctx-divider" />
              <button
                type="button"
                role="menuitem"
                className="nx-ctx-item danger"
                onClick={() => {
                  onClose();
                  onDelete(message);
                }}
              >
                <Trash2 size={14} />
                <span>Удалить</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
