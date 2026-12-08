import { describe, expect, it } from 'vitest';
import { createSeedState } from './seed.js';
import { PostgresPersistence, type PgPoolLike, type PgQueryClientLike } from './postgresPersistence.js';
import type { DatabaseState } from '../types.js';

interface RecordedTx {
  queries: string[];
  committed: boolean;
  rolledBack: boolean;
}

function createFakePgPool(options?: {
  initialLoadedState?: DatabaseState | null;
  delayOnTx?: number;
  failTxNumber?: number;
}) {
  const transactions: RecordedTx[] = [];
  let txCounter = 0;

  const pool: PgPoolLike = {
    async query<T = Record<string, unknown>>(text: string): Promise<{ rows: T[] }> {
      if (text.includes('SELECT state FROM nexus_runtime_state') && options?.initialLoadedState) {
        return { rows: [{ state: options.initialLoadedState } as unknown as T] };
      }
      return { rows: [] };
    },
    async connect(): Promise<PgQueryClientLike> {
      const txIndex = ++txCounter;
      const tx: RecordedTx = { queries: [], committed: false, rolledBack: false };
      transactions.push(tx);
      return {
        async query<T = Record<string, unknown>>(text: string): Promise<{ rows: T[] }> {
          const normalized = text.trim().replace(/\s+/g, ' ');
          tx.queries.push(normalized);
          if (normalized === 'BEGIN' && options?.delayOnTx && txIndex === 1) {
            await new Promise((r) => setTimeout(r, options.delayOnTx));
          }
          if (options?.failTxNumber === txIndex && normalized.startsWith('INSERT INTO messages')) {
            throw new Error('simulated_neon_timeout');
          }
          if (normalized === 'COMMIT') tx.committed = true;
          if (normalized === 'ROLLBACK') tx.rolledBack = true;
          return { rows: [] };
        },
        release() {
          // no-op
        },
      };
    },
    async end(): Promise<void> {
      // no-op
    },
  };

  return { pool, transactions };
}

describe('PostgresPersistence coalescing & digest caching', () => {
  it('coalesces multiple synchronous enqueueSave calls into a single transaction and uses digest caching for incremental writes', async () => {
    const state = createSeedState();
    const { pool, transactions } = createFakePgPool({ initialLoadedState: structuredClone(state) });
    const pg = new PostgresPersistence(pool);

    // Load initial state -> primes all entity digests
    const loaded = await pg.loadState();
    expect(loaded).not.toBeNull();

    // Simulate addMessage + updateConversation firing in the same tick
    const targetConv = state.conversations[0];
    const nowIso = new Date().toISOString();
    state.messages.push({
      id: 'msg_fast_1',
      conversationId: targetConv.id,
      organizationId: targetConv.organizationId,
      direction: 'out',
      senderUserId: state.users[0].id,
      senderName: state.users[0].name,
      text: 'Мгновенное сообщение',
      deliveryStatus: 'sent',
      createdAt: nowIso,
      timeLabel: '12:00',
    });
    pg.enqueueSave(state);

    targetConv.updatedAt = nowIso;
    targetConv.lastActivityLabel = '12:00';
    pg.enqueueSave(state);

    await pg.flush();

    // 2 enqueueSave calls in the same tick -> coalesced into exactly 1 transaction!
    expect(transactions).toHaveLength(1);
    expect(transactions[0].committed).toBe(true);

    // Inside that transaction: BEGIN + nexus_runtime_state + 1 updated conversation + 1 new message + COMMIT
    // Zero redundant INSERTs into users, organizations, contacts, memberships, or old messages!
    const inserts = transactions[0].queries.filter((q) => q.startsWith('INSERT INTO'));
    expect(inserts.some((q) => q.startsWith('INSERT INTO nexus_runtime_state'))).toBe(true);
    expect(inserts.some((q) => q.startsWith('INSERT INTO conversations'))).toBe(true);
    expect(inserts.some((q) => q.startsWith('INSERT INTO messages'))).toBe(true);
    expect(inserts.some((q) => q.startsWith('INSERT INTO users'))).toBe(false);
    expect(inserts.some((q) => q.startsWith('INSERT INTO organizations'))).toBe(false);
    expect(inserts.some((q) => q.startsWith('INSERT INTO contacts'))).toBe(false);
    expect(inserts.length).toBeLessThanOrEqual(4);
  });

  it('coalesces burst writes arriving during an in-flight transaction into a single follow-up transaction', async () => {
    const state = createSeedState();
    const { pool, transactions } = createFakePgPool({
      initialLoadedState: structuredClone(state),
      delayOnTx: 25,
    });
    const pg = new PostgresPersistence(pool);
    await pg.loadState();

    const targetConv = state.conversations[0];
    // Trigger tx #1
    targetConv.updatedAt = '2026-12-08T12:00:01.000Z';
    pg.enqueueSave(state);
    // Let microtask start tx #1
    await Promise.resolve();
    await Promise.resolve();

    // Fire 5 rapid mutations while tx #1 is in flight
    for (let i = 2; i <= 6; i++) {
      targetConv.updatedAt = `2026-12-08T12:00:0${i}.000Z`;
      pg.enqueueSave(state);
    }

    await pg.flush();

    // Should execute only 2 transactions total (tx #1 + 1 coalesced tail tx), NOT 6!
    expect(transactions).toHaveLength(2);
    expect(transactions[0].committed).toBe(true);
    expect(transactions[1].committed).toBe(true);
  });

  it('does not poison digest caches when a transaction rolls back', async () => {
    const state = createSeedState();
    const { pool, transactions } = createFakePgPool({
      initialLoadedState: structuredClone(state),
      failTxNumber: 1,
    });
    const pg = new PostgresPersistence(pool);
    await pg.loadState();

    const targetConv = state.conversations[0];
    const nowIso = new Date().toISOString();
    state.messages.push({
      id: 'msg_retry_1',
      conversationId: targetConv.id,
      organizationId: targetConv.organizationId,
      direction: 'out',
      senderUserId: state.users[0].id,
      text: 'Проверка отката',
      deliveryStatus: 'sent',
      createdAt: nowIso,
      timeLabel: '12:01',
    });

    pg.enqueueSave(state);
    await expect(pg.flush()).rejects.toThrow('simulated_neon_timeout');
    expect(transactions[0].rolledBack).toBe(true);

    // Retry save: msg_retry_1 must STILL be inserted because tx #1 rolled back
    pg.enqueueSave(state);
    await pg.flush();
    expect(transactions).toHaveLength(2);
    expect(transactions[1].committed).toBe(true);
    expect(transactions[1].queries.some((q) => q.startsWith('INSERT INTO messages'))).toBe(true);
  });
});
