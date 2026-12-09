import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MessageContextMenu } from './MessageContextMenu';
import type { Message } from '../types';

const sampleMsg: Message = {
  id: 'msg_ctx_1',
  conversationId: 'conv_1',
  organizationId: 'org_1',
  direction: 'out',
  senderUserId: 'u_1',
  senderName: 'Дана',
  text: 'График пересдач выйдет завтра',
  createdAt: '2026-12-09T10:00:00.000Z',
  timeLabel: '10:00',
};

describe('MessageContextMenu', () => {
  it('renders quick reactions and actions, invokes callbacks, and closes on Escape', () => {
    const onClose = vi.fn();
    const onReact = vi.fn();
    const onReply = vi.fn();
    const onCopy = vi.fn();
    const onDelete = vi.fn();

    render(
      <MessageContextMenu
        state={{ message: sampleMsg, x: 160, y: 180 }}
        currentUserId="u_1"
        isAdmin={false}
        quickReactions={['👍', '❤️', '🔥']}
        onClose={onClose}
        onReact={onReact}
        onMoreReactions={vi.fn()}
        onShowReactors={vi.fn()}
        onReply={onReply}
        onEdit={vi.fn()}
        onCopy={onCopy}
        onTogglePin={vi.fn()}
        onForward={vi.fn()}
        onDelete={onDelete}
      />
    );

    expect(screen.getByRole('menu', { name: 'Действия с сообщением' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Ответить' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Изменить' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Копировать' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Удалить' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Реакция 🔥' }));
    expect(onReact).toHaveBeenCalledWith(sampleMsg, '🔥');
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('menuitem', { name: 'Ответить' }));
    expect(onReply).toHaveBeenCalledWith(sampleMsg);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(3);
  });
});
