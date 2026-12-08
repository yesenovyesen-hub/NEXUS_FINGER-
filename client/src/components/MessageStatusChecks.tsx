import React from 'react';
import { Check, CheckCheck, Clock } from 'lucide-react';
import type { Message } from '../types';

export interface MessageStatusChecksProps {
  status?: Message['deliveryStatus'] | null;
  placement: 'bubble' | 'list';
}

export const MessageStatusChecks: React.FC<MessageStatusChecksProps> = ({ status, placement }) => {
  if (!status || status === 'failed') return null;

  const size = placement === 'list' ? 15 : 14;

  if (status === 'queued') {
    return (
      <span
        className={`nx-read-check nx-read-check--${placement} is-queued`}
        role="img"
        aria-label="Отправка"
        title="Отправка..."
        data-status="queued"
      >
        <Clock size={size - 2} strokeWidth={2.2} aria-hidden="true" />
      </span>
    );
  }

  if (status === 'read') {
    return (
      <span
        className={`nx-read-check nx-read-check--${placement} is-read`}
        role="img"
        aria-label="Прочитано"
        title="Прочитано"
        data-status="read"
      >
        <CheckCheck size={size} strokeWidth={2.35} aria-hidden="true" />
      </span>
    );
  }

  if (status === 'delivered') {
    return (
      <span
        className={`nx-read-check nx-read-check--${placement} is-delivered`}
        role="img"
        aria-label="Доставлено"
        title="Доставлено"
        data-status="delivered"
      >
        <CheckCheck size={size} strokeWidth={2.35} aria-hidden="true" />
      </span>
    );
  }

  return (
    <span
      className={`nx-read-check nx-read-check--${placement} is-sent`}
      role="img"
      aria-label="Отправлено"
      title="Отправлено"
      data-status="sent"
    >
      <Check size={size} strokeWidth={2.35} aria-hidden="true" />
    </span>
  );
};
