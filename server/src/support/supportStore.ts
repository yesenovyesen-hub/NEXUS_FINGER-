import crypto from 'node:crypto';
import type { Pool } from 'pg';

export type SupportTicketStatus = 'answered_ai' | 'escalated' | 'answered_operator';
export type SupportMessageRole = 'user' | 'assistant' | 'operator';

export interface SupportStoredMessage {
  id: string;
  sessionId: string;
  ticketId: string;
  role: SupportMessageRole;
  senderName?: string | null;
  text: string;
  handledBy?: 'gemini' | 'faq_fallback' | 'operator_escalation' | 'operator_reply' | null;
  escalatedToTelegram?: boolean;
  telegramSent?: boolean;
  helpful?: boolean | null;
  createdAt: string;
}

export interface SupportTicketRecord {
  ticketId: string;
  sessionId: string;
  userId?: string | null;
  userName: string;
  userEmail?: string | null;
  userHandle?: string | null;
  question: string;
  status: SupportTicketStatus;
  category: string;
  helpful?: boolean | null;
  createdAt: string;
  updatedAt: string;
}

export interface TelegramMessageLink {
  chatId: string;
  messageId: number;
  ticketId: string;
}

export class SupportStore {
  private readonly pool: Pool | null;
  private initialized = false;

  // In-memory fallback (also used when PostgreSQL is not configured)
  private readonly tickets = new Map<string, SupportTicketRecord>();
  private readonly messages: SupportStoredMessage[] = [];
  private readonly tgLinks = new Map<string, string>(); // `${chatId}:${messageId}` -> ticketId

  constructor(pool: Pool | null = null) {
    this.pool = pool;
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;
    if (!this.pool) return;

    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS support_tickets (
        ticket_id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        user_id TEXT,
        user_name TEXT NOT NULL,
        user_email TEXT,
        user_handle TEXT,
        question TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'answered_ai',
        category TEXT NOT NULL DEFAULT 'general',
        helpful BOOLEAN,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_support_tickets_session
        ON support_tickets (session_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS support_messages (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        ticket_id TEXT NOT NULL,
        role TEXT NOT NULL,
        sender_name TEXT,
        text TEXT NOT NULL,
        handled_by TEXT,
        escalated_to_telegram BOOLEAN NOT NULL DEFAULT FALSE,
        telegram_sent BOOLEAN NOT NULL DEFAULT FALSE,
        helpful BOOLEAN,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_support_messages_session
        ON support_messages (session_id, created_at ASC);

      CREATE TABLE IF NOT EXISTS support_telegram_links (
        chat_id TEXT NOT NULL,
        message_id BIGINT NOT NULL,
        ticket_id TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (chat_id, message_id)
      );
    `);
  }

  async saveTicket(record: SupportTicketRecord): Promise<void> {
    await this.init();
    this.tickets.set(record.ticketId, record);

    if (!this.pool) return;
    await this.pool.query(
      `
      INSERT INTO support_tickets (
        ticket_id, session_id, user_id, user_name, user_email, user_handle,
        question, status, category, helpful, created_at, updated_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
      ON CONFLICT (ticket_id) DO UPDATE SET
        status = EXCLUDED.status,
        category = EXCLUDED.category,
        helpful = COALESCE(EXCLUDED.helpful, support_tickets.helpful),
        updated_at = EXCLUDED.updated_at
      `,
      [
        record.ticketId,
        record.sessionId,
        record.userId ?? null,
        record.userName,
        record.userEmail ?? null,
        record.userHandle ?? null,
        record.question,
        record.status,
        record.category,
        record.helpful ?? null,
        record.createdAt,
        record.updatedAt,
      ]
    );
  }

  async getTicket(ticketId: string): Promise<SupportTicketRecord | null> {
    await this.init();
    const cached = this.tickets.get(ticketId);
    if (cached) return cached;
    if (!this.pool) return null;

    const res = await this.pool.query(
      `SELECT ticket_id, session_id, user_id, user_name, user_email, user_handle,
              question, status, category, helpful, created_at, updated_at
       FROM support_tickets WHERE ticket_id = $1 LIMIT 1`,
      [ticketId]
    );
    const row = res.rows[0];
    if (!row) return null;
    const record: SupportTicketRecord = {
      ticketId: row.ticket_id,
      sessionId: row.session_id,
      userId: row.user_id,
      userName: row.user_name,
      userEmail: row.user_email,
      userHandle: row.user_handle,
      question: row.question,
      status: row.status,
      category: row.category,
      helpful: row.helpful,
      createdAt: new Date(row.created_at).toISOString(),
      updatedAt: new Date(row.updated_at).toISOString(),
    };
    this.tickets.set(record.ticketId, record);
    return record;
  }

  async addMessage(input: Omit<SupportStoredMessage, 'id'> & { id?: string }): Promise<SupportStoredMessage> {
    await this.init();
    const msg: SupportStoredMessage = {
      ...input,
      id: input.id || `smsg_${crypto.randomBytes(6).toString('hex')}`,
    };
    this.messages.push(msg);
    if (this.messages.length > 2000) {
      this.messages.splice(0, this.messages.length - 2000);
    }

    if (this.pool) {
      await this.pool.query(
        `
        INSERT INTO support_messages (
          id, session_id, ticket_id, role, sender_name, text,
          handled_by, escalated_to_telegram, telegram_sent, helpful, created_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
        ON CONFLICT (id) DO NOTHING
        `,
        [
          msg.id,
          msg.sessionId,
          msg.ticketId,
          msg.role,
          msg.senderName ?? null,
          msg.text,
          msg.handledBy ?? null,
          Boolean(msg.escalatedToTelegram),
          Boolean(msg.telegramSent),
          msg.helpful ?? null,
          msg.createdAt,
        ]
      );
    }
    return msg;
  }

  async getSessionMessages(sessionId: string, limit = 80): Promise<SupportStoredMessage[]> {
    await this.init();
    if (!sessionId) return [];

    if (!this.pool) {
      return this.messages.filter((m) => m.sessionId === sessionId).slice(-limit);
    }

    const res = await this.pool.query(
      `
      SELECT id, session_id, ticket_id, role, sender_name, text,
             handled_by, escalated_to_telegram, telegram_sent, helpful, created_at
      FROM support_messages
      WHERE session_id = $1
      ORDER BY created_at ASC
      LIMIT $2
      `,
      [sessionId, limit]
    );

    return res.rows.map((row) => ({
      id: row.id,
      sessionId: row.session_id,
      ticketId: row.ticket_id,
      role: row.role,
      senderName: row.sender_name,
      text: row.text,
      handledBy: row.handled_by,
      escalatedToTelegram: Boolean(row.escalated_to_telegram),
      telegramSent: Boolean(row.telegram_sent),
      helpful: row.helpful,
      createdAt: new Date(row.created_at).toISOString(),
    }));
  }

  async setTicketFeedback(
    ticketId: string,
    helpful: boolean,
    escalatedToTelegram: boolean,
    telegramSent: boolean
  ): Promise<void> {
    await this.init();
    const now = new Date().toISOString();
    const existing = this.tickets.get(ticketId);
    if (existing) {
      existing.helpful = helpful;
      if (escalatedToTelegram) existing.status = 'escalated';
      existing.updatedAt = now;
    }

    for (const msg of this.messages) {
      if (msg.ticketId === ticketId && msg.role === 'assistant') {
        msg.helpful = helpful;
        if (escalatedToTelegram) {
          msg.escalatedToTelegram = true;
          msg.telegramSent = telegramSent;
        }
      }
    }

    if (!this.pool) return;
    await this.pool.query(
      `
      UPDATE support_tickets
      SET helpful = $2,
          status = CASE WHEN $3 THEN 'escalated' ELSE status END,
          updated_at = $4
      WHERE ticket_id = $1
      `,
      [ticketId, helpful, escalatedToTelegram, now]
    );
    await this.pool.query(
      `
      UPDATE support_messages
      SET helpful = $2,
          escalated_to_telegram = CASE WHEN $3 THEN TRUE ELSE escalated_to_telegram END,
          telegram_sent = CASE WHEN $4 THEN TRUE ELSE telegram_sent END
      WHERE ticket_id = $1 AND role = 'assistant'
      `,
      [ticketId, helpful, escalatedToTelegram, telegramSent]
    );
  }

  async linkTelegramMessage(chatId: string, messageId: number, ticketId: string): Promise<void> {
    await this.init();
    this.tgLinks.set(`${chatId}:${messageId}`, ticketId);
    if (!this.pool) return;
    await this.pool.query(
      `
      INSERT INTO support_telegram_links (chat_id, message_id, ticket_id)
      VALUES ($1, $2, $3)
      ON CONFLICT (chat_id, message_id) DO UPDATE SET ticket_id = EXCLUDED.ticket_id
      `,
      [chatId, messageId, ticketId]
    );
  }

  async findTicketByTelegramMessage(chatId: string, messageId: number): Promise<string | null> {
    await this.init();
    const key = `${chatId}:${messageId}`;
    const cached = this.tgLinks.get(key);
    if (cached) return cached;
    if (!this.pool) return null;

    const res = await this.pool.query(
      `SELECT ticket_id FROM support_telegram_links WHERE chat_id = $1 AND message_id = $2 LIMIT 1`,
      [chatId, messageId]
    );
    const ticketId = res.rows[0]?.ticket_id ? String(res.rows[0].ticket_id) : null;
    if (ticketId) this.tgLinks.set(key, ticketId);
    return ticketId;
  }

  async markTicketAnsweredByOperator(ticketId: string): Promise<void> {
    await this.init();
    const now = new Date().toISOString();
    const existing = this.tickets.get(ticketId);
    if (existing) {
      existing.status = 'answered_operator';
      existing.updatedAt = now;
    }
    if (!this.pool) return;
    await this.pool.query(
      `UPDATE support_tickets SET status = 'answered_operator', updated_at = $2 WHERE ticket_id = $1`,
      [ticketId, now]
    );
  }
}
