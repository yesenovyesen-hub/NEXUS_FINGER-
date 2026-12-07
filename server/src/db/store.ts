import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseState } from '../types.js';
import { createProductionInitialState, createSeedState } from './seed.js';
import { CoreStore } from './coreStore.js';
import { PostgresPersistence } from './postgresPersistence.js';

export type PersistenceMode = 'postgres' | 'json' | 'memory';

export class NexusStore extends CoreStore {
  readonly persistenceMode: PersistenceMode;
  private readonly pgPersistence: PostgresPersistence | null;

  constructor(
    filePath: string | null,
    options?: {
      initialState?: DatabaseState;
      pgPersistence?: PostgresPersistence;
    }
  ) {
    const pgPersistence = options?.pgPersistence ?? null;
    const resolved = !pgPersistence && filePath ? path.resolve(filePath) : null;

    let state: DatabaseState | undefined = options?.initialState;
    if (!state && resolved && fs.existsSync(resolved)) {
      state = JSON.parse(fs.readFileSync(resolved, 'utf8')) as DatabaseState;
      if (!Array.isArray(state.users) || !Array.isArray(state.organizations)) {
        throw new Error('Invalid Nexus data store');
      }
    }

    super(state ?? createSeedState(), (value) => {
      if (pgPersistence) {
        pgPersistence.enqueueSave(value);
        return;
      }
      if (!resolved) return;
      fs.mkdirSync(path.dirname(resolved), { recursive: true });
      fs.writeFileSync(`${resolved}.tmp`, JSON.stringify(value, null, 2), 'utf8');
      fs.renameSync(`${resolved}.tmp`, resolved);
    });

    this.pgPersistence = pgPersistence;
    this.persistenceMode = pgPersistence ? 'postgres' : resolved ? 'json' : 'memory';

    // Persist initial state only for JSON or freshly created PostgreSQL state
    if (!pgPersistence || !options?.initialState) {
      this.persist();
    }
  }

  static async create(options: {
    filePath: string | null;
    databaseUrl?: string;
    production?: boolean;
  }): Promise<NexusStore> {
    const databaseUrl = options.databaseUrl?.trim();
    if (databaseUrl) {
      const pg = new PostgresPersistence(databaseUrl);
      await pg.init();
      const existing = await pg.loadState();
      const initialState = existing ?? (options.production ? createProductionInitialState() : createSeedState());
      const store = new NexusStore(null, {
        initialState,
        pgPersistence: pg,
      });
      if (!existing) {
        store.persist();
        await store.flush();
      }
      return store;
    }

    if (options.production && options.filePath && !fs.existsSync(path.resolve(options.filePath))) {
      return new NexusStore(options.filePath, { initialState: createProductionInitialState() });
    }
    return new NexusStore(options.filePath);
  }

  getPgPool() {
    return this.pgPersistence?.getPool() ?? null;
  }

  async flush(): Promise<void> {
    if (this.pgPersistence) {
      await this.pgPersistence.flush();
    }
  }

  async close(): Promise<void> {
    if (this.pgPersistence) {
      await this.pgPersistence.close();
    }
  }
}
