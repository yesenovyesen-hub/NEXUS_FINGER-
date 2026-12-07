import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import type { DatabaseState } from '../types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveMigrationsDir(): string {
  const localDir = path.join(__dirname, 'migrations');
  if (fs.existsSync(localDir)) return localDir;
  const srcFallback = path.resolve(__dirname, '../../src/db/migrations');
  if (fs.existsSync(srcFallback)) return srcFallback;
  return localDir;
}

export class PostgresPersistence {
  private readonly pool: Pool;
  private writeChain: Promise<void> = Promise.resolve();
  private lastError: Error | null = null;
  private syncedMessageDigest = new Map<string, string>();
  private syncedMediaIds = new Set<string>();

  constructor(databaseUrl: string) {
    const needsSsl =
      databaseUrl.includes('neon.tech') ||
      databaseUrl.includes('sslmode=require') ||
      databaseUrl.includes('sslmode=verify') ||
      process.env.PGSSLMODE === 'require';

    this.pool = new Pool({
      connectionString: databaseUrl,
      max: Number(process.env.PG_POOL_MAX || 10),
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 15_000,
      ssl: needsSsl ? { rejectUnauthorized: false } : undefined,
    });
  }

  getPool(): Pool {
    return this.pool;
  }

  async init(): Promise<void> {
    await this.runMigrations();
  }

  private async runMigrations(): Promise<void> {
    const migrationsDir = resolveMigrationsDir();
    if (!fs.existsSync(migrationsDir)) {
      throw new Error(`PostgreSQL migrations directory not found: ${migrationsDir}`);
    }
    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const appliedRes = await this.pool.query<{ version: string }>('SELECT version FROM schema_migrations');
    const applied = new Set(appliedRes.rows.map((r) => r.version));

    for (const file of files) {
      if (applied.has(file)) continue;
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT DO NOTHING', [file]);
        await client.query('COMMIT');
        console.log(`[NEXUS PG] Applied migration: ${file}`);
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    }
  }

  async loadState(): Promise<DatabaseState | null> {
    const res = await this.pool.query<{ state: DatabaseState }>(
      'SELECT state FROM nexus_runtime_state WHERE id = 1'
    );
    if (!res.rows.length || !res.rows[0]?.state) return null;
    const loaded = res.rows[0].state;
    if (!Array.isArray(loaded.users) || !Array.isArray(loaded.organizations)) {
      return null;
    }
    return loaded;
  }

  enqueueSave(state: DatabaseState): void {
    // Capture an immutable snapshot immediately so subsequent in-memory mutations don't race
    const snapshotJson = JSON.stringify(state);
    const snapshot = JSON.parse(snapshotJson) as DatabaseState;

    this.writeChain = this.writeChain
      .then(() => this.persistTransaction(snapshot, snapshotJson))
      .catch((err) => {
        this.lastError = err instanceof Error ? err : new Error(String(err));
        console.error('[NEXUS PG] Failed to persist state:', this.lastError.message);
      });
  }

  async flush(): Promise<void> {
    await this.writeChain;
    if (this.lastError) {
      const err = this.lastError;
      this.lastError = null;
      throw err;
    }
  }

  async close(): Promise<void> {
    try {
      await this.writeChain;
    } finally {
      await this.pool.end();
    }
  }

  private async persistTransaction(state: DatabaseState, snapshotJson: string): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      // 1. Atomic runtime state snapshot
      await client.query(
        `INSERT INTO nexus_runtime_state (id, state, updated_at)
         VALUES (1, $1::jsonb, NOW())
         ON CONFLICT (id) DO UPDATE
           SET state = EXCLUDED.state,
               updated_at = NOW()`,
        [snapshotJson]
      );

      // 2. Mirror core relational entities so Neon SQL tables stay normalized & queryable
      for (const u of state.users) {
        await client.query(
          `INSERT INTO users (id, email, username, name, bio, google_sub, avatar_url, password_hash, global_role, avatar_initials, last_seen_at, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
           ON CONFLICT (id) DO UPDATE SET
             email = EXCLUDED.email,
             username = EXCLUDED.username,
             name = EXCLUDED.name,
             bio = EXCLUDED.bio,
             google_sub = EXCLUDED.google_sub,
             avatar_url = EXCLUDED.avatar_url,
             password_hash = EXCLUDED.password_hash,
             global_role = EXCLUDED.global_role,
             avatar_initials = EXCLUDED.avatar_initials,
             last_seen_at = EXCLUDED.last_seen_at`,
          [
            u.id,
            u.email,
            u.username ?? null,
            u.name,
            u.bio ?? '',
            u.googleSub ?? null,
            u.avatarUrl ?? null,
            u.passwordHash,
            u.globalRole,
            u.avatarInitials,
            u.lastSeenAt ?? null,
            u.createdAt,
          ]
        );
      }

      for (const org of state.organizations) {
        await client.query(
          `INSERT INTO organizations (id, slug, name, category, description, phone, archived, archived_at, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           ON CONFLICT (id) DO UPDATE SET
             slug = EXCLUDED.slug,
             name = EXCLUDED.name,
             category = EXCLUDED.category,
             description = EXCLUDED.description,
             phone = EXCLUDED.phone,
             archived = EXCLUDED.archived,
             archived_at = EXCLUDED.archived_at,
             updated_at = EXCLUDED.updated_at`,
          [
            org.id,
            org.slug,
            org.name,
            org.category,
            org.description,
            org.phone,
            org.archived,
            org.archivedAt ?? null,
            org.createdAt,
            org.updatedAt,
          ]
        );
      }

      const userIdSet = new Set(state.users.map((u) => u.id));
      const orgIdSet = new Set(state.organizations.map((o) => o.id));

      for (const m of state.memberships) {
        if (!userIdSet.has(m.userId) || !orgIdSet.has(m.organizationId)) continue;
        await client.query(
          `INSERT INTO organization_memberships (id, organization_id, user_id, role, created_at)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (organization_id, user_id) DO UPDATE SET role = EXCLUDED.role`,
          [m.id, m.organizationId, m.userId, m.role, m.createdAt]
        );
      }

      const contactIdSet = new Set<string>();
      for (const c of state.contacts) {
        if (!orgIdSet.has(c.organizationId)) continue;
        contactIdSet.add(c.id);
        await client.query(
          `INSERT INTO contacts (id, organization_id, name, phone, whatsapp_opt_in, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (id) DO UPDATE SET
             name = EXCLUDED.name,
             phone = EXCLUDED.phone,
             whatsapp_opt_in = EXCLUDED.whatsapp_opt_in,
             updated_at = EXCLUDED.updated_at`,
          [c.id, c.organizationId, c.name, c.phone, c.whatsappOptIn, c.createdAt, c.updatedAt]
        );
      }

      const convIdSet = new Set<string>();
      for (const conv of state.conversations) {
        if (!orgIdSet.has(conv.organizationId) || !contactIdSet.has(conv.contactId) || !userIdSet.has(conv.ownerUserId)) {
          continue;
        }
        convIdSet.add(conv.id);
        await client.query(
          `INSERT INTO conversations (
             id, organization_id, contact_id, status, owner_user_id, unread_count,
             pinned_message_id, is_group, channel_type, direct_key, created_at, updated_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
           ON CONFLICT (id) DO UPDATE SET
             status = EXCLUDED.status,
             owner_user_id = EXCLUDED.owner_user_id,
             unread_count = EXCLUDED.unread_count,
             pinned_message_id = EXCLUDED.pinned_message_id,
             is_group = EXCLUDED.is_group,
             channel_type = EXCLUDED.channel_type,
             direct_key = EXCLUDED.direct_key,
             updated_at = EXCLUDED.updated_at`,
          [
            conv.id,
            conv.organizationId,
            conv.contactId,
            conv.status,
            conv.ownerUserId,
            conv.unreadCount,
            conv.pinnedMessageId ?? null,
            conv.isGroup,
            conv.channelType ?? 'workspace',
            conv.directKey ?? null,
            conv.createdAt,
            conv.updatedAt,
          ]
        );

        if (Array.isArray(conv.participantIds)) {
          for (const pid of conv.participantIds) {
            if (!userIdSet.has(pid)) continue;
            const role = pid === conv.ownerUserId ? 'owner' : 'member';
            const unread = conv.unreadByUser?.[pid] ?? 0;
            await client.query(
              `INSERT INTO conversation_participants (conversation_id, user_id, role, unread_count)
               VALUES ($1, $2, $3, $4)
               ON CONFLICT (conversation_id, user_id) DO UPDATE SET
                 unread_count = EXCLUDED.unread_count`,
              [conv.id, pid, role, unread]
            );
          }
        }
      }

      const mediaIdSet = new Set<string>();
      for (const med of state.media) {
        if (!orgIdSet.has(med.organizationId) || !userIdSet.has(med.uploadedByUserId)) continue;
        mediaIdSet.add(med.id);
        if (this.syncedMediaIds.has(med.id)) continue;
        await client.query(
          `INSERT INTO media_attachments (
             id, organization_id, uploaded_by_user_id, kind, file_name, mime_type,
             size_bytes, duration_seconds, width, height, storage_driver, storage_key, created_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
           ON CONFLICT (id) DO NOTHING`,
          [
            med.id,
            med.organizationId,
            med.uploadedByUserId,
            med.kind,
            med.fileName,
            med.mimeType,
            med.sizeBytes,
            med.durationSeconds ?? null,
            med.width ?? null,
            med.height ?? null,
            med.storageDriver,
            med.storageKey,
            med.createdAt,
          ]
        );
        this.syncedMediaIds.add(med.id);
      }

      const messageIdSet = new Set<string>();
      for (const msg of state.messages) {
        if (!convIdSet.has(msg.conversationId) || !orgIdSet.has(msg.organizationId)) continue;
        messageIdSet.add(msg.id);
        const digest = `${msg.text}|${msg.deliveryStatus || ''}|${msg.editedAt || ''}|${msg.deletedAt || ''}`;
        if (this.syncedMessageDigest.get(msg.id) === digest) continue;
        const senderId = msg.senderUserId && userIdSet.has(msg.senderUserId) ? msg.senderUserId : null;
        const attachmentId = msg.attachment?.id && mediaIdSet.has(msg.attachment.id) ? msg.attachment.id : null;
        await client.query(
          `INSERT INTO messages (
             id, conversation_id, organization_id, direction, system_type,
             sender_user_id, text_content, attachment_id, sticker_id, forwarded,
             delivery_status, reply_to_message_id, edited_at, deleted_at, created_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
           ON CONFLICT (id) DO UPDATE SET
             text_content = EXCLUDED.text_content,
             delivery_status = EXCLUDED.delivery_status,
             edited_at = EXCLUDED.edited_at,
             deleted_at = EXCLUDED.deleted_at`,
          [
            msg.id,
            msg.conversationId,
            msg.organizationId,
            msg.direction,
            msg.systemType ?? null,
            senderId,
            msg.text,
            attachmentId,
            msg.stickerId ?? null,
            Boolean(msg.forwarded),
            msg.deliveryStatus ?? 'sent',
            msg.replyTo?.id ?? null,
            msg.editedAt ?? null,
            msg.deletedAt ?? null,
            msg.createdAt,
          ]
        );
        this.syncedMessageDigest.set(msg.id, digest);
      }

      if (Array.isArray(state.messageReactions)) {
        for (const r of state.messageReactions) {
          if (!messageIdSet.has(r.messageId) || !userIdSet.has(r.userId)) continue;
          await client.query(
            `INSERT INTO message_reactions (message_id, user_id, emoji, updated_at)
             VALUES ($1, $2, $3, NOW())
             ON CONFLICT (message_id, user_id) DO UPDATE SET
               emoji = EXCLUDED.emoji,
               updated_at = NOW()`,
            [r.messageId, r.userId, r.emoji]
          );
        }
      }

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
}
