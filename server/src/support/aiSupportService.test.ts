import { describe, expect, it, vi } from 'vitest';
import { AiSupportService } from './aiSupportService.js';
import { escapeTelegramHtml, formatTelegramEscalationMessage, TelegramSupportNotifier } from './telegramNotifier.js';

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('AiSupportService & TelegramSupportNotifier', () => {
  it('answers simple FAQ questions via Gemini WITHOUT escalating to Telegram', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      makeJsonResponse({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    canAnswer: true,
                    needsHuman: false,
                    confidence: 0.94,
                    category: 'transfers',
                    answer: 'Откройте меню «⋯» в шапке диалога и выберите «Передать коллеге».',
                    escalationReason: '',
                    summaryForOperator: '',
                  }),
                },
              ],
            },
          },
        ],
      })
    );

    const notifier = new TelegramSupportNotifier({
      botToken: '123:test-token',
      chatId: '-100123456',
      fetchImpl: fetchMock,
    });
    const service = new AiSupportService({
      geminiApiKey: 'test-gemini-key',
      geminiModel: 'gemini-2.5-flash',
      telegramNotifier: notifier,
      fetchImpl: fetchMock,
    });

    const result = await service.ask({
      question: 'Как передать диалог коллеге?',
      user: { name: 'Есен', email: 'yesen@example.com' },
    });

    expect(result.handledBy).toBe('gemini');
    expect(result.escalatedToTelegram).toBe(false);
    expect(result.telegramSent).toBe(false);
    expect(result.answer).toContain('Передать коллеге');
    // Only Gemini was called, Telegram API was NOT called
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain('generativelanguage.googleapis.com');
  });

  it('escalates complex questions to Telegram when Gemini sets needsHuman=true', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        makeJsonResponse({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      canAnswer: false,
                      needsHuman: true,
                      confidence: 0.35,
                      category: 'bug',
                      answer: 'Похоже на проблему с сервером. Передаю ваш запрос специалисту.',
                      escalationReason: 'Пользователь жалуется на ошибку синхронизации',
                      summaryForOperator: 'У клиента не синхронизируются сообщения после обновления.',
                    }),
                  },
                ],
              },
            },
          ],
        })
      )
      .mockResolvedValueOnce(makeJsonResponse({ ok: true, result: { message_id: 42 } }));

    const notifier = new TelegramSupportNotifier({
      botToken: '123:test-token',
      chatId: '-100123456',
      fetchImpl: fetchMock,
    });
    const service = new AiSupportService({
      geminiApiKey: 'test-gemini-key',
      telegramNotifier: notifier,
      fetchImpl: fetchMock,
    });

    const result = await service.ask({
      question: 'После обновления выдаёт <script>ошибка 500</script> в базе',
      user: { name: 'Алия', email: 'aliya@example.com', username: 'aliya_k' },
    });

    expect(result.escalatedToTelegram).toBe(true);
    expect(result.telegramSent).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1][0])).toContain('api.telegram.org');

    const tgPayload = JSON.parse(String(fetchMock.mock.calls[1][1]?.body)) as { chat_id: string; text: string };
    expect(tgPayload.chat_id).toBe('-100123456');
    expect(tgPayload.text).toContain(result.ticketId);
    expect(tgPayload.text).toContain('&lt;script&gt;ошибка 500&lt;/script&gt;');
    expect(tgPayload.text).toContain('@aliya_k');
  });

  it('uses local FAQ fallback when GEMINI_API_KEY is not set and escalates unknown issues', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(makeJsonResponse({ ok: true }));
    const notifier = new TelegramSupportNotifier({
      botToken: '123:test-token',
      chatId: '999999',
      fetchImpl: fetchMock,
    });
    const service = new AiSupportService({
      geminiApiKey: '',
      telegramNotifier: notifier,
      fetchImpl: fetchMock,
    });

    expect(service.getStatus().aiMode).toBe('faq_fallback');

    const simple = await service.ask({ question: 'Как сменить тему на тёмную?' });
    expect(simple.handledBy).toBe('faq_fallback');
    expect(simple.escalatedToTelegram).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();

    const complex = await service.ask({ question: 'У меня списались деньги дважды, помогите!' });
    expect(complex.escalatedToTelegram).toBe(true);
    expect(complex.telegramSent).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('handles manual escalation directly to Telegram', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(makeJsonResponse({ ok: true }));
    const notifier = new TelegramSupportNotifier({
      botToken: '123:test-token',
      chatId: '999999',
      fetchImpl: fetchMock,
    });
    const service = new AiSupportService({
      geminiApiKey: 'test-key',
      telegramNotifier: notifier,
      fetchImpl: fetchMock,
    });

    const res = await service.ask({
      question: 'Нужен срочный звонок по договору',
      escalate: true,
      user: { name: 'Марат' },
    });

    expect(res.handledBy).toBe('operator_escalation');
    expect(res.escalatedToTelegram).toBe(true);
    expect(res.telegramSent).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('escapes HTML safely in Telegram notifications', () => {
    expect(escapeTelegramHtml('a < b & c > d')).toBe('a &lt; b &amp; c &gt; d');
    const msg = formatTelegramEscalationMessage({
      ticketId: 'SUP-ABC123',
      question: '<b>test</b>',
      userName: 'User <1>',
      category: 'bug',
      escalationReason: 'Reason & check',
      createdAt: new Date().toISOString(),
    });
    expect(msg).toContain('&lt;b&gt;test&lt;/b&gt;');
    expect(msg).toContain('User &lt;1&gt;');
  });
});
