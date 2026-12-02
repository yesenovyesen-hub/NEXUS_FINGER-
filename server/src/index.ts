import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { createNexusApp } from './app.js';
import { NexusStore } from './db/store.js';
import { RealtimeHub } from './realtime/wsHub.js';
import { createMediaStorage } from './storage/mediaStorage.js';
import { validateAuthConfiguration, verifyPassword } from './auth/authService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '../../.env') });
validateAuthConfiguration();

const PORT = Number(process.env.PORT || 3001);
const HOST = process.env.HOST || '127.0.0.1';

const dataFile = path.resolve(__dirname, '../data/nexus-db.json');
const uploadsDir = path.resolve(__dirname, '..', process.env.MEDIA_LOCAL_DIR || './uploads');

const store = new NexusStore(dataFile);
if (process.env.NODE_ENV === 'production' && store.getUsers().some((u) => verifyPassword('nexus2026', u.passwordHash))) {
  throw new Error('Replace all seeded demonstration passwords before starting a private production backend.');
}
const hub = new RealtimeHub(store);
const storage = createMediaStorage(uploadsDir);
const { app, transfers, whatsapp } = createNexusApp({ store, hub, storage });

const server = http.createServer(app);
hub.attach(server);

// Periodically sweep expired transfers on authoritative server clock
const sweepInterval = setInterval(() => transfers.sweepExpired(), 1000);
sweepInterval.unref?.();

server.listen(PORT, HOST, () => {
  const wa = whatsapp.getStatus();
  console.log(`[NEXUS 2.0 API] Listening on http://${HOST}:${PORT}`);
  console.log(`[NEXUS 2.0 WS]  WebSocket ready on ws://${HOST}:${PORT}/ws`);
  console.log(`[NEXUS 2.0 DB]  Local persistent store: ${dataFile}`);
  console.log(`[NEXUS 2.0 WA]  WhatsApp mode: ${wa.mode} (${wa.configured ? 'Meta Cloud API' : 'local simulation'})`);
});

process.on('SIGINT', () => {
  transfers.dispose();
  hub.close();
  server.close(() => process.exit(0));
});
