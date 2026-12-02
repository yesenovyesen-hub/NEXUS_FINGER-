import fs from 'node:fs';
import { createSeedState } from '../server/dist/db/seed.js';

// Only source-controlled fictional seed data; never read the local runtime DB.
const state = createSeedState();
for (const user of state.users) user.passwordHash = '';
fs.writeFileSync(new URL('../client/src/demo/seed.json', import.meta.url), JSON.stringify(state));
