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

const IS_PROD = process.env.NODE_ENV === 'production';
const PORT = Number(process.env.PORT || 3001);
const HOST = process.env.HOST || (IS_PROD ? '0.0.0.0' : '127.0.0.1');

const dataFile = path.resolve(__dirname, '../data/nexus-db.json');
const uploadsDir = path.resolve(__dirname, '..', process.env.MEDIA_LOCAL_DIR || './uploads');

async function bootstrap() {
  const store = await NexusStore.create({
    filePath: dataFile,
    databaseUrl: process.env.DATABASE_URL,
    production: IS_PROD,
  });

  if (IS_PROD && store.getUsers().some((u) => verifyPassword('nexus2026', u.passwordHash))) {
    throw new Error('Replace all seeded demonstration passwords before starting a private production backend.');
  }

  const hub = new RealtimeHub(store);
  const storage = createMediaStorage(uploadsDir, store.getPgPool());
  const { app, transfers, whatsapp, aiSupport, telegramBridge } = createNexusApp({ store, hub, storage });

  const server = http.createServer(app);
  hub.attach(server);

  // Periodically sweep expired transfers on authoritative server clock
  const sweepInterval = setInterval(() => transfers.sweepExpired(), 1000);
  sweepInterval.unref?.();

  server.listen(PORT, HOST, () => {
    const wa = whatsapp.getStatus();
    console.log(`[NEXUS 2.0 API] Listening on http://${HOST}:${PORT}`);
    console.log(`[NEXUS 2.0 WS]  WebSocket ready on ws://${HOST}:${PORT}/ws`);
    console.log(`[NEXUS 2.0 DB]  Persistence mode: ${store.persistenceMode}`);
    console.log(`[NEXUS 2.0 R2]  Media storage driver: ${storage.driver}`);
    console.log(`[NEXUS 2.0 WA]  WhatsApp mode: ${wa.mode} (${wa.configured ? 'Meta Cloud API' : 'local simulation'})`);

    // Auto-register Telegram Support Bot webhook in production so operators can reply directly to tickets
    const publicBase =
      (process.env.PUBLIC_API_URL || '').trim() ||
      (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN.trim()}` : '');
    if (publicBase && aiSupport.getStatus().telegramConfigured) {
      void aiSupport.registerTelegramWebhook(publicBase).then((r) => {
        if (r.ok) {
          console.log(`[NEXUS 2.0 TG]  Support webhook active (${aiSupport.getStatus().operatorCount} operator(s))`);
        } else {
          console.warn(`[NEXUS 2.0 TG]  Support webhook setup skipped: ${r.error}`);
        }
      });
    }
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[NEXUS 2.0] Received ${signal}, shutting down gracefully...`);
    transfers.dispose();
    void telegramBridge.dispose();
    hub.close();
    server.close(async () => {
      try {
        await store.flush();
        await store.close();
      } catch (err) {
        console.error('[NEXUS 2.0] Error flushing store on shutdown:', err);
      }
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  console.error('[NEXUS 2.0] Fatal startup error:', err);
  process.exit(1);
});
