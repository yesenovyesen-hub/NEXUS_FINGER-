import crypto from 'node:crypto';
import type { Pool } from 'pg';

export interface TelegramAccountMeta {
  id: string;
  name: string;
  username?: string | null;
  phone?: string | null;
}

export interface StoredTelegramSession {
  userId: string;
  sessionString: string;
  account: TelegramAccountMeta;
  updatedAt: string;
}

function getEncryptionKey(): Buffer {
  const secret = (
    process.env.TELEGRAM_SESSION_SECRET ||
    process.env.JWT_SECRET ||
    'nexus-local-dev-telegram-session-key'
  ).trim();
  return crypto.createHash('sha256').update(`nexus-tg-session-v1:${secret}`).digest();
}

export function encryptSessionString(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptSessionString(payload: string): string | null {
  try {
    const parts = payload.split(':');
    if (parts.length !== 4 || parts[0] !== 'v1') return null;
    const iv = Buffer.from(parts[1], 'base64');
    const tag = Buffer.from(parts[2], 'base64');
    const data = Buffer.from(parts[3], 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', getEncryptionKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

export class TelegramSessionStore {
  private readonly pool: Pool | null;
  private initialized = false;
  private readonly memory = new Map<string, StoredTelegramSession>();

  constructor(pool: Pool | null = null) {
    this.pool = pool;
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;
    if (!this.pool) return;

    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS telegram_user_sessions (
        user_id TEXT PRIMARY KEY,
        encrypted_session TEXT NOT NULL,
        tg_user_id TEXT NOT NULL,
        tg_name TEXT NOT NULL,
        tg_username TEXT,
        tg_phone TEXT,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
  }

  async save(record: StoredTelegramSession): Promise<void> {
    await this.init();
    this.memory.set(record.userId, record);

    if (!this.pool) return;
    const encrypted = encryptSessionString(record.sessionString);
    await this.pool.query(
      `
      INSERT INTO telegram_user_sessions (
        user_id, encrypted_session, tg_user_id, tg_name, tg_username, tg_phone, updated_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      ON CONFLICT (user_id) DO UPDATE SET
        encrypted_session = EXCLUDED.encrypted_session,
        tg_user_id = EXCLUDED.tg_user_id,
        tg_name = EXCLUDED.tg_name,
        tg_username = EXCLUDED.tg_username,
        tg_phone = EXCLUDED.tg_phone,
        updated_at = EXCLUDED.updated_at
      `,
      [
        record.userId,
        encrypted,
        record.account.id,
        record.account.name,
        record.account.username ?? null,
        record.account.phone ?? null,
        record.updatedAt,
      ]
    );
  }

  async get(userId: string): Promise<StoredTelegramSession | null> {
    await this.init();
    const cached = this.memory.get(userId);
    if (cached) return cached;
    if (!this.pool) return null;

    const res = await this.pool.query(
      `SELECT user_id, encrypted_session, tg_user_id, tg_name, tg_username, tg_phone, updated_at
       FROM telegram_user_sessions WHERE user_id = $1 LIMIT 1`,
      [userId]
    );
    const row = res.rows[0];
    if (!row) return null;
    const sessionString = decryptSessionString(String(row.encrypted_session || ''));
    if (!sessionString) return null;

    const record: StoredTelegramSession = {
      userId: row.user_id,
      sessionString,
      account: {
        id: String(row.tg_user_id),
        name: String(row.tg_name || 'Telegram'),
        username: row.tg_username ? String(row.tg_username) : null,
        phone: row.tg_phone ? String(row.tg_phone) : null,
      },
      updatedAt: new Date(row.updated_at).toISOString(),
    };
    this.memory.set(userId, record);
    return record;
  }

  async remove(userId: string): Promise<void> {
    await this.init();
    this.memory.delete(userId);
    if (!this.pool) return;
    await this.pool.query(`DELETE FROM telegram_user_sessions WHERE user_id = $1`, [userId]);
  }
}
