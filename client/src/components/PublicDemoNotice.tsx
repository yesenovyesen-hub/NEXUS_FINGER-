import React from 'react';

export function PublicDemoNotice() {
  if (import.meta.env.VITE_PUBLIC_DEMO !== 'true') return null;
  return <div className="nx-demo-notice" role="status">ПУБЛИЧНОЕ ДЕМО · Вымышленные данные · Всё хранится только в этом браузере · WhatsApp и рассылки — симуляция</div>;
}
