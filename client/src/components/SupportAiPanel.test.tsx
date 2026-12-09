import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { SupportAiPanel } from './SupportAiPanel';
import { api } from '../api/client';

describe('SupportAiPanel', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders status badges and answers a quick question without Telegram escalation', async () => {
    vi.spyOn(api, 'getSupportStatus').mockResolvedValue({
      aiMode: 'gemini',
      model: 'gemini-2.5-flash',
      telegramConfigured: true,
    });
    vi.spyOn(api, 'getSupportHistory').mockResolvedValue({ messages: [] });
    vi.spyOn(api, 'askSupport').mockResolvedValue({
      sessionId: 'sess_test1',
      ticketId: 'SUP-112233',
      answer: 'Откройте меню «⋯» и выберите «Передать коллеге».',
      handledBy: 'gemini',
      category: 'transfers',
      confidence: 0.95,
      escalatedToTelegram: false,
      telegramSent: false,
      telegramConfigured: true,
      createdAt: new Date().toISOString(),
    });

    render(<SupportAiPanel />);

    expect(await screen.findByText('gemini-2.5-flash')).toBeInTheDocument();
    expect(screen.getByText('Telegram: активен')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Как передать диалог коллеге?' }));

    expect(await screen.findByText(/Передать коллеге/)).toBeInTheDocument();
    expect(screen.getByText('Решено ИИ без эскалации')).toBeInTheDocument();
  });

  it('shows Telegram escalation badge when question is escalated', async () => {
    vi.spyOn(api, 'getSupportStatus').mockResolvedValue({
      aiMode: 'gemini',
      model: 'gemini-2.5-flash',
      telegramConfigured: true,
    });
    vi.spyOn(api, 'getSupportHistory').mockResolvedValue({ messages: [] });
    const askSpy = vi.spyOn(api, 'askSupport').mockResolvedValue({
      sessionId: 'sess_test2',
      ticketId: 'SUP-998877',
      answer: 'Передал ваше обращение специалисту в Telegram.',
      handledBy: 'operator_escalation',
      category: 'manual_escalation',
      confidence: 1,
      escalatedToTelegram: true,
      telegramSent: true,
      telegramConfigured: true,
      createdAt: new Date().toISOString(),
    });

    render(<SupportAiPanel />);

    const input = screen.getByLabelText('Вопрос в техподдержку');
    fireEvent.change(input, { target: { value: 'Не загружаются файлы, ошибка 500' } });
    fireEvent.click(screen.getByRole('button', { name: 'Оператору в TG' }));

    await waitFor(() => {
      expect(askSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          question: 'Не загружаются файлы, ошибка 500',
          escalate: true,
        })
      );
    });
    expect(await screen.findByText('Передано оператору в Telegram')).toBeInTheDocument();
  });
});
