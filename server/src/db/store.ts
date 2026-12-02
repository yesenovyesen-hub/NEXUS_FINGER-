import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseState } from '../types.js';
import { createSeedState } from './seed.js';
import { CoreStore } from './coreStore.js';

export class NexusStore extends CoreStore {
  constructor(filePath: string | null) {
    const resolved = filePath ? path.resolve(filePath) : null;
    let state: DatabaseState | undefined;
    if (resolved && fs.existsSync(resolved)) {
      state = JSON.parse(fs.readFileSync(resolved, 'utf8')) as DatabaseState;
      if (!Array.isArray(state.users) || !Array.isArray(state.organizations)) throw new Error('Invalid Nexus data store');
    }
    super(state ?? createSeedState(), (value) => {
      if (!resolved) return;
      fs.mkdirSync(path.dirname(resolved), { recursive: true });
      fs.writeFileSync(`${resolved}.tmp`, JSON.stringify(value, null, 2), 'utf8');
      fs.renameSync(`${resolved}.tmp`, resolved);
    });
    this.persist();
  }
}
