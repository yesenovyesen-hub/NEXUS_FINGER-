import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import type { DatabaseState } from '../types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface PgQueryClientLike {
  query<T = Record<string, unknown>>(text: string, values?: unknown[]): Promise<{ rows: T[] }>;
  release(): void;
}

export interface PgPoolLike {
  query<T = Record<string, unknown>>(text: string, values?: unknown[]): Promise<{ rows: T[] }>;
  connect(): Promise<PgQueryClientLike>;
  end(): Promise<void>;
}

function resolveMigrationsDir(): string {
  const localDir = path.join(__dirname, 'migrations');
  if (fs.existsSync(localDir)) return localDir;
  const srcFallback = path.resolve(__dirname, '../../src/db/migrations');
  if (fs.existsSync(srcFallback)) return srcFallback;
  return localDir;
}

function userDigest(u: DatabaseState['users'][number]): string {
  return [
    u.email,
    u.username ?? '',
    u.name,
    u.bio ?? '',
    u.googleSub ?? '',
    u.avatarUrl ?? '',
    u.passwordHash,
    u.globalRole,
    u.avatarInitials,
    u.lastSeenAt ?? '',
  ].join('|');
}

function orgDigest(org: DatabaseState['organizations'][number]): string {
  return [
    org.slug,
    org.name,
    org.category,
    org.description,
    org.phone,
    org.archived ? '1' : '0',
    org.archivedAt ?? '',
    org.updatedAt,
  ].join('|');
}

function membershipDigest(m: DatabaseState['memberships'][number]): string {
  return `${m.id}|${m.role}`;
}

function contactDigest(c: DatabaseState['contacts'][number]): string {
  return `${c.name}|${c.phone}|${c.whatsappOptIn ? '1' : '0'}|${c.updatedAt}`;
}

function convDigest(conv: DatabaseState['conversations'][number]): string {
  return [
    conv.status,
    conv.ownerUserId,
    String(conv.unreadCount),
    conv.pinnedMessageId ?? '',
    conv.isGroup ? '1' : '0',
    conv.channelType ?? 'workspace',
    conv.directKey ?? '',
    conv.updatedAt,
  ].join('|');
}

function messageDigest(msg: DatabaseState['messages'][number]): string {
  return [
    msg.text,
    msg.deliveryStatus || '',
    msg.editedAt || '',
    msg.deletedAt || '',
    msg.replyTo?.id || '',
    msg.attachment?.id || '',
    msg.stickerId || '',
  ].join('|');
}

export class PostgresPersistence {
  private readonly pool: PgPoolLike;
  private pendingState: DatabaseState | null = null;
  private drainScheduled = false;
  private draining = false;
  private drainPromise: Promise<void> | null = null;
  private resolveDrainWaiters: Array<() => void> = [];
  private lastError: Error | null = null;

  private syncedUserDigest = new Map<string, string>();
  private syncedOrgDigest = new Map<string, string>();
  private syncedMembershipDigest = new Map<string, string>();
  private syncedContactDigest = new Map<string, string>();
  private syncedConvDigest = new Map<string, string>();
  private syncedParticipantDigest = new Map<string, string>();
  private syncedMediaIds = new Set<string>();
  private syncedMessageDigest = new Map<string, string>();
  private syncedReactionDigest = new Map<string, string>();

  constructor(databaseUrlOrPool: string | PgPoolLike) {
    if (typeof databaseUrlOrPool === 'string') {
      const databaseUrl = databaseUrlOrPool;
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
    } else {
      this.pool = databaseUrlOrPool;
    }
  }

  getPool(): Pool {
    return this.pool as Pool;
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

  private primeDigests(state: DatabaseState): void {
    const userIdSet = new Set(state.users.map((u) => u.id));
    const orgIdSet = new Set(state.organizations.map((o) => o.id));
    for (const u of state.users) {
      this.syncedUserDigest.set(u.id, userDigest(u));
    }
    for (const org of state.organizations) {
      this.syncedOrgDigest.set(org.id, orgDigest(org));
    }
    for (const m of state.memberships) {
      if (userIdSet.has(m.userId) && orgIdSet.has(m.organizationId)) {
        this.syncedMembershipDigest.set(`${m.organizationId}:${m.userId}`, membershipDigest(m));
      }
    }
    const contactIdSet = new Set<string>();
    for (const c of state.contacts) {
      if (!orgIdSet.has(c.organizationId)) continue;
      contactIdSet.add(c.id);
      this.syncedContactDigest.set(c.id, contactDigest(c));
    }
    const convIdSet = new Set<string>();
    for (const conv of state.conversations) {
      if (!orgIdSet.has(conv.organizationId) || !contactIdSet.has(conv.contactId) || !userIdSet.has(conv.ownerUserId)) {
        continue;
      }
      convIdSet.add(conv.id);
      this.syncedConvDigest.set(conv.id, convDigest(conv));
      if (Array.isArray(conv.participantIds)) {
        for (const pid of conv.participantIds) {
          if (!userIdSet.has(pid)) continue;
          const role = pid === conv.ownerUserId ? 'owner' : 'member';
          const unread = conv.unreadByUser?.[pid] ?? 0;
          this.syncedParticipantDigest.set(`${conv.id}:${pid}`, `${role}|${unread}`);
        }
      }
    }
    for (const med of state.media) {
      if (orgIdSet.has(med.organizationId) && userIdSet.has(med.uploadedByUserId)) {
        this.syncedMediaIds.add(med.id);
      }
    }
    const messageIdSet = new Set<string>();
    for (const msg of state.messages) {
      if (!convIdSet.has(msg.conversationId) || !orgIdSet.has(msg.organizationId)) continue;
      messageIdSet.add(msg.id);
      this.syncedMessageDigest.set(msg.id, messageDigest(msg));
    }
    if (Array.isArray(state.messageReactions)) {
      for (const r of state.messageReactions) {
        if (messageIdSet.has(r.messageId) && userIdSet.has(r.userId)) {
          this.syncedReactionDigest.set(`${r.messageId}:${r.userId}`, r.emoji);
        }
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
    this.primeDigests(loaded);
    return loaded;
  }

  /**
   * Coalesces rapid in-memory mutations (e.g. addMessage + updateConversation in the same tick,
   * or bursts while a Neon transaction is already in flight) into a single transaction carrying
   * the latest state snapshot.
   */
  enqueueSave(state: DatabaseState): void {
    this.pendingState = state;
    if (!this.drainPromise) {
      this.drainPromise = new Promise<void>((resolve) => {
        this.resolveDrainWaiters.push(resolve);
      });
    }
    if (!this.drainScheduled && !this.draining) {
      this.drainScheduled = true;
      queueMicrotask(() => {
        this.drainScheduled = false;
        void this.drainLoop();
      });
    }
  }

  private async drainLoop(): Promise<void> {
    if (this.draining) return;
    this.draining = true;
    try {
      while (this.pendingState) {
        const nextState = this.pendingState;
        this.pendingState = null;
        const snapshotJson = JSON.stringify(nextState);
        const snapshot = JSON.parse(snapshotJson) as DatabaseState;
        try {
          await this.persistTransaction(snapshot, snapshotJson);
        } catch (err) {
          this.lastError = err instanceof Error ? err : new Error(String(err));
          console.error('[NEXUS PG] Failed to persist state:', this.lastError.message);
        }
      }
    } finally {
      this.draining = false;
      if (this.pendingState) {
        // Another save arrived right at the tail; continue draining before resolving waiters
        void this.drainLoop();
      } else {
        const waiters = this.resolveDrainWaiters;
        this.resolveDrainWaiters = [];
        this.drainPromise = null;
        for (const resolve of waiters) resolve();
      }
    }
  }

  async flush(): Promise<void> {
    while (this.drainPromise || this.pendingState || this.drainScheduled || this.draining) {
      if (this.drainPromise) {
        await this.drainPromise;
      } else {
        await Promise.resolve();
      }
    }
    if (this.lastError) {
      const err = this.lastError;
      this.lastError = null;
      throw err;
    }
  }

  async close(): Promise<void> {
    try {
      if (this.drainPromise || this.pendingState || this.drainScheduled || this.draining) {
        await this.flush().catch(() => {});
      }
    } finally {
      await this.pool.end();
    }
  }

  private async persistTransaction(state: DatabaseState, snapshotJson: string): Promise<void> {
    const client = await this.pool.connect();
    // Stage digest updates and only commit them to memory after COMMIT succeeds
    const nextUserDigests: Array<[string, string]> = [];
    const nextOrgDigests: Array<[string, string]> = [];
    const nextMembershipDigests: Array<[string, string]> = [];
    const nextContactDigests: Array<[string, string]> = [];
    const nextConvDigests: Array<[string, string]> = [];
    const nextParticipantDigests: Array<[string, string]> = [];
    const nextMediaIds: string[] = [];
    const nextMessageDigests: Array<[string, string]> = [];
    const nextReactionDigests: Array<[string, string]> = [];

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

      // 2. Incrementally mirror only changed core relational entities so Neon stays normalized with minimal SQL RTTs
      for (const u of state.users) {
        const digest = userDigest(u);
        if (this.syncedUserDigest.get(u.id) === digest) continue;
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
        nextUserDigests.push([u.id, digest]);
      }

      for (const org of state.organizations) {
        const digest = orgDigest(org);
        if (this.syncedOrgDigest.get(org.id) === digest) continue;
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
        nextOrgDigests.push([org.id, digest]);
      }

      const userIdSet = new Set(state.users.map((u) => u.id));
      const orgIdSet = new Set(state.organizations.map((o) => o.id));

      for (const m of state.memberships) {
        if (!userIdSet.has(m.userId) || !orgIdSet.has(m.organizationId)) continue;
        const key = `${m.organizationId}:${m.userId}`;
        const digest = membershipDigest(m);
        if (this.syncedMembershipDigest.get(key) === digest) continue;
        await client.query(
          `INSERT INTO organization_memberships (id, organization_id, user_id, role, created_at)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (organization_id, user_id) DO UPDATE SET role = EXCLUDED.role`,
          [m.id, m.organizationId, m.userId, m.role, m.createdAt]
        );
        nextMembershipDigests.push([key, digest]);
      }

      const contactIdSet = new Set<string>();
      for (const c of state.contacts) {
        if (!orgIdSet.has(c.organizationId)) continue;
        contactIdSet.add(c.id);
        const digest = contactDigest(c);
        if (this.syncedContactDigest.get(c.id) === digest) continue;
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
        nextContactDigests.push([c.id, digest]);
      }

      const convIdSet = new Set<string>();
      for (const conv of state.conversations) {
        if (!orgIdSet.has(conv.organizationId) || !contactIdSet.has(conv.contactId) || !userIdSet.has(conv.ownerUserId)) {
          continue;
        }
        convIdSet.add(conv.id);
        const digest = convDigest(conv);
        if (this.syncedConvDigest.get(conv.id) !== digest) {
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
          nextConvDigests.push([conv.id, digest]);
        }

        if (Array.isArray(conv.participantIds)) {
          for (const pid of conv.participantIds) {
            if (!userIdSet.has(pid)) continue;
            const role = pid === conv.ownerUserId ? 'owner' : 'member';
            const unread = conv.unreadByUser?.[pid] ?? 0;
            const pKey = `${conv.id}:${pid}`;
            const pDigest = `${role}|${unread}`;
            if (this.syncedParticipantDigest.get(pKey) === pDigest) continue;
            await client.query(
              `INSERT INTO conversation_participants (conversation_id, user_id, role, unread_count)
               VALUES ($1, $2, $3, $4)
               ON CONFLICT (conversation_id, user_id) DO UPDATE SET
                 unread_count = EXCLUDED.unread_count`,
              [conv.id, pid, role, unread]
            );
            nextParticipantDigests.push([pKey, pDigest]);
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
        nextMediaIds.push(med.id);
      }

      const messageIdSet = new Set<string>();
      for (const msg of state.messages) {
        if (!convIdSet.has(msg.conversationId) || !orgIdSet.has(msg.organizationId)) continue;
        messageIdSet.add(msg.id);
        const digest = messageDigest(msg);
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
        nextMessageDigests.push([msg.id, digest]);
      }

      if (Array.isArray(state.messageReactions)) {
        for (const r of state.messageReactions) {
          if (!messageIdSet.has(r.messageId) || !userIdSet.has(r.userId)) continue;
          const rKey = `${r.messageId}:${r.userId}`;
          if (this.syncedReactionDigest.get(rKey) === r.emoji) continue;
          await client.query(
            `INSERT INTO message_reactions (message_id, user_id, emoji, updated_at)
             VALUES ($1, $2, $3, NOW())
             ON CONFLICT (message_id, user_id) DO UPDATE SET
               emoji = EXCLUDED.emoji,
               updated_at = NOW()`,
            [r.messageId, r.userId, r.emoji]
          );
          nextReactionDigests.push([rKey, r.emoji]);
        }
      }

      await client.query('COMMIT');

      for (const [k, v] of nextUserDigests) this.syncedUserDigest.set(k, v);
      for (const [k, v] of nextOrgDigests) this.syncedOrgDigest.set(k, v);
      for (const [k, v] of nextMembershipDigests) this.syncedMembershipDigest.set(k, v);
      for (const [k, v] of nextContactDigests) this.syncedContactDigest.set(k, v);
      for (const [k, v] of nextConvDigests) this.syncedConvDigest.set(k, v);
      for (const [k, v] of nextParticipantDigests) this.syncedParticipantDigest.set(k, v);
      for (const id of nextMediaIds) this.syncedMediaIds.add(id);
      for (const [k, v] of nextMessageDigests) this.syncedMessageDigest.set(k, v);
      for (const [k, v] of nextReactionDigests) this.syncedReactionDigest.set(k, v);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
}
