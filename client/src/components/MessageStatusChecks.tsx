import React from 'react';
import { Check, CheckCheck } from 'lucide-react';
import type { Message } from '../types';

export interface MessageStatusChecksProps {
  status?: Message['deliveryStatus'] | null;
  placement: 'bubble' | 'list';
}

export const MessageStatusChecks: React.FC<MessageStatusChecksProps> = ({ status, placement }) => {
  if (!status || status === 'failed') return null;

  const size = placement === 'list' ? 15 : 14;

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
