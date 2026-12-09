export interface TelegramEscalationPayload {
  ticketId: string;
  question: string;
  userName: string;
  userEmail?: string | null;
  userHandle?: string | null;
  category: string;
  escalationReason: string;
  aiSummary?: string;
  manualRequest?: boolean;
  createdAt: string;
}

export interface TelegramSendResult {
  sent: boolean;
  configured: boolean;
  error?: string;
}

export interface TelegramNotifierConfig {
  botToken: string;
  chatId: string;
  threadId?: string;
  fetchImpl?: typeof fetch;
}

export function escapeTelegramHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function truncateText(input: string, maxLen: number): string {
  const trimmed = input.trim();
  if (trimmed.length <= maxLen) return trimmed;
  return `${trimmed.slice(0, Math.max(0, maxLen - 1)).trimEnd()}…`;
}

export function formatTelegramEscalationMessage(payload: TelegramEscalationPayload): string {
  const header = payload.manualRequest
    ? '📩 <b>Запрос живого оператора — NEXUS Техподдержка</b>'
    : '🆘 <b>Сложный вопрос (ИИ передал оператору) — NEXUS Техподдержка</b>';

  const senderParts = [escapeTelegramHtml(payload.userName || 'Гость')];
  if (payload.userHandle) senderParts.push(`@${escapeTelegramHtml(payload.userHandle.replace(/^@/, ''))}`);
  if (payload.userEmail) senderParts.push(escapeTelegramHtml(payload.userEmail));

  const lines = [
    header,
    '',
    `<b>Тикет:</b> <code>${escapeTelegramHtml(payload.ticketId)}</code>`,
    `<b>Пользователь:</b> ${senderParts.join(' · ')}`,
    `<b>Категория:</b> ${escapeTelegramHtml(payload.category || 'general')}`,
    `<b>Причина передачи:</b> ${escapeTelegramHtml(truncateText(payload.escalationReason || 'Требуется помощь специалиста', 240))}`,
    '',
    '<b>Вопрос пользователя:</b>',
    `<blockquote>${escapeTelegramHtml(truncateText(payload.question, 1400))}</blockquote>`,
  ];

  if (payload.aiSummary && payload.aiSummary.trim()) {
    lines.push(
      '',
      `<b>Комментарий ИИ:</b> ${escapeTelegramHtml(truncateText(payload.aiSummary, 600))}`
    );
  }

  return lines.join('\n').slice(0, 4050);
}

export class TelegramSupportNotifier {
  private readonly botToken: string;
  private readonly chatId: string;
  private readonly threadId?: string;
  private readonly fetchImpl: typeof fetch;

  constructor(config?: Partial<TelegramNotifierConfig>) {
    this.botToken = (config?.botToken ?? process.env.TELEGRAM_SUPPORT_BOT_TOKEN ?? '').trim();
    this.chatId = (config?.chatId ?? process.env.TELEGRAM_SUPPORT_CHAT_ID ?? '').trim();
    const rawThread = (config?.threadId ?? process.env.TELEGRAM_SUPPORT_THREAD_ID ?? '').trim();
    this.threadId = rawThread || undefined;
    this.fetchImpl = config?.fetchImpl ?? fetch;
  }

  isConfigured(): boolean {
    return Boolean(this.botToken && this.chatId);
  }

  async sendEscalation(payload: TelegramEscalationPayload): Promise<TelegramSendResult> {
    if (!this.isConfigured()) {
      return {
        sent: false,
        configured: false,
        error: 'TELEGRAM_SUPPORT_BOT_TOKEN или TELEGRAM_SUPPORT_CHAT_ID не настроены.',
      };
    }

    const endpoint = `https://api.telegram.org/bot${this.botToken}/sendMessage`;
    const body: Record<string, unknown> = {
      chat_id: this.chatId,
      text: formatTelegramEscalationMessage(payload),
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    };

    if (this.threadId && /^\d+$/.test(this.threadId)) {
      body.message_thread_id = Number(this.threadId);
    }

    const maxAttempts = 2;
    let lastError = 'Не удалось отправить уведомление в Telegram.';

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const resp = await this.fetchImpl(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(8000),
        });

        if (resp.ok) {
          return { sent: true, configured: true };
        }

        const retryable = resp.status === 429 || resp.status >= 500;
        lastError = `Telegram API вернул статус ${resp.status}`;
        if (!retryable || attempt === maxAttempts) {
          return { sent: false, configured: true, error: lastError };
        }
      } catch (err) {
        lastError = err instanceof Error ? err.message : 'Сетевая ошибка при отправке в Telegram';
        if (attempt === maxAttempts) {
          return { sent: false, configured: true, error: lastError };
        }
      }

      const backoffMs = 300 * attempt + Math.floor(Math.random() * 150);
      await new Promise((resolve) => setTimeout(resolve, backoffMs));
    }

    return { sent: false, configured: true, error: lastError };
  }
}
