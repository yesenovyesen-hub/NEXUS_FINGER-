import crypto from 'node:crypto';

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

export interface TelegramSentMessageRef {
  chatId: string;
  messageId: number;
}

export interface TelegramSendResult {
  sent: boolean;
  configured: boolean;
  sentMessages: TelegramSentMessageRef[];
  error?: string;
}

export interface TelegramNotifierConfig {
  botToken: string;
  chatId?: string;
  chatIds?: string[];
  threadId?: string;
  webhookSecret?: string;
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

function parseChatIds(rawSingle?: string, rawList?: string, explicit?: string[]): string[] {
  const combined = new Set<string>();
  const addFrom = (val?: string) => {
    if (!val) return;
    for (const part of val.split(/[\s,;]+/)) {
      const clean = part.trim();
      if (clean) combined.add(clean);
    }
  };
  if (Array.isArray(explicit)) {
    for (const item of explicit) addFrom(item);
  }
  addFrom(rawSingle);
  addFrom(rawList);
  return [...combined];
}

export function formatTelegramEscalationMessage(payload: TelegramEscalationPayload): string {
  const header = payload.manualRequest
    ? '📩 <b>Запрос живого оператора (NEXUS Техподдержка)</b>'
    : '🆘 <b>Сложный вопрос (NEXUS Техподдержка)</b>';

  const senderParts = [escapeTelegramHtml(payload.userName || 'Гость')];
  if (payload.userHandle) senderParts.push(`@${escapeTelegramHtml(payload.userHandle.replace(/^@/, ''))}`);
  if (payload.userEmail) senderParts.push(escapeTelegramHtml(payload.userEmail));

  const lines = [
    header,
    '',
    `<b>Тикет:</b> <code>${escapeTelegramHtml(payload.ticketId)}</code>`,
    `<b>Пользователь:</b> ${senderParts.join(' · ')}`,
    `<b>Категория:</b> ${escapeTelegramHtml(payload.category || 'general')}`,
    `<b>Причина:</b> ${escapeTelegramHtml(truncateText(payload.escalationReason || 'Требуется помощь специалиста', 240))}`,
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

  lines.push('', '<i>Чтобы ответить пользователю прямо в чат NEXUS, нажми «Ответить» (Reply) на это сообщение</i>');

  return lines.join('\n').slice(0, 4050);
}

export class TelegramSupportNotifier {
  private readonly botToken: string;
  private readonly chatIds: string[];
  private readonly threadId?: string;
  private readonly webhookSecret: string;
  private readonly fetchImpl: typeof fetch;

  constructor(config?: Partial<TelegramNotifierConfig>) {
    this.botToken = (config?.botToken ?? process.env.TELEGRAM_SUPPORT_BOT_TOKEN ?? '').trim();
    const envSingle = config?.chatId !== undefined ? config.chatId : process.env.TELEGRAM_SUPPORT_CHAT_ID;
    const envList = config?.chatIds !== undefined ? undefined : process.env.TELEGRAM_SUPPORT_CHAT_IDS;
    this.chatIds = parseChatIds(envSingle, envList, config?.chatIds);
    const rawThread = (config?.threadId ?? process.env.TELEGRAM_SUPPORT_THREAD_ID ?? '').trim();
    this.threadId = rawThread || undefined;
    this.fetchImpl = config?.fetchImpl ?? fetch;

    const configuredSecret = (config?.webhookSecret ?? process.env.TELEGRAM_SUPPORT_WEBHOOK_SECRET ?? '').trim();
    if (configuredSecret) {
      this.webhookSecret = configuredSecret;
    } else if (this.botToken) {
      this.webhookSecret = crypto
        .createHmac('sha256', 'nexus-support-tg-webhook-v1')
        .update(this.botToken)
        .digest('hex')
        .slice(0, 48);
    } else {
      this.webhookSecret = '';
    }
  }

  isConfigured(): boolean {
    return Boolean(this.botToken && this.chatIds.length > 0);
  }

  getOperatorChatIds(): string[] {
    return [...this.chatIds];
  }

  isAuthorizedOperator(chatId: string | number): boolean {
    const idStr = String(chatId).trim();
    return this.chatIds.includes(idStr);
  }

  getWebhookSecret(): string {
    return this.webhookSecret;
  }

  verifyWebhookSecret(headerValue?: string | null): boolean {
    if (!this.webhookSecret) return false;
    if (!headerValue) return false;
    const a = Buffer.from(headerValue.trim());
    const b = Buffer.from(this.webhookSecret);
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  async registerWebhook(publicBaseUrl: string): Promise<{ ok: boolean; error?: string }> {
    if (!this.botToken || !publicBaseUrl) {
      return { ok: false, error: 'Missing bot token or public base URL' };
    }
    const cleanBase = publicBaseUrl.replace(/\/$/, '');
    const webhookUrl = `${cleanBase}/api/support/telegram/webhook`;
    const endpoint = `https://api.telegram.org/bot${this.botToken}/setWebhook`;

    try {
      const resp = await this.fetchImpl(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: webhookUrl,
          secret_token: this.webhookSecret,
          allowed_updates: ['message'],
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!resp.ok) {
        return { ok: false, error: `Telegram setWebhook HTTP ${resp.status}` };
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'setWebhook failed' };
    }
  }

  async sendDirectMessage(chatId: string, htmlText: string): Promise<TelegramSentMessageRef | null> {
    if (!this.botToken || !chatId) return null;
    const endpoint = `https://api.telegram.org/bot${this.botToken}/sendMessage`;
    const body: Record<string, unknown> = {
      chat_id: chatId,
      text: htmlText.slice(0, 4050),
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    };
    if (this.threadId && /^\d+$/.test(this.threadId) && chatId.startsWith('-')) {
      body.message_thread_id = Number(this.threadId);
    }

    const maxAttempts = 2;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const resp = await this.fetchImpl(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(8000),
        });
        if (resp.ok) {
          const data = (await resp.json().catch(() => ({}))) as { result?: { message_id?: number } };
          return {
            chatId,
            messageId: Number(data?.result?.message_id || 0),
          };
        }
        const retryable = resp.status === 429 || resp.status >= 500;
        if (!retryable || attempt === maxAttempts) {
          return null;
        }
      } catch {
        if (attempt === maxAttempts) return null;
      }
      const backoffMs = 250 * attempt + Math.floor(Math.random() * 120);
      await new Promise((resolve) => setTimeout(resolve, backoffMs));
    }
    return null;
  }

  async sendEscalation(payload: TelegramEscalationPayload): Promise<TelegramSendResult> {
    if (!this.isConfigured()) {
      return {
        sent: false,
        configured: false,
        sentMessages: [],
        error: 'TELEGRAM_SUPPORT_BOT_TOKEN или TELEGRAM_SUPPORT_CHAT_ID не настроены.',
      };
    }

    const html = formatTelegramEscalationMessage(payload);
    const results = await Promise.all(
      this.chatIds.map((chatId) => this.sendDirectMessage(chatId, html))
    );
    const sentMessages = results.filter((r): r is TelegramSentMessageRef => r !== null);

    return {
      sent: sentMessages.length > 0,
      configured: true,
      sentMessages,
      ...(sentMessages.length === 0 ? { error: 'Не удалось доставить уведомление операторам в Telegram' } : {}),
    };
  }
}
