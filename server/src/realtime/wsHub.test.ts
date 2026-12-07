import { it, expect } from 'vitest';
import http from 'node:http';
import { once } from 'node:events';
import WebSocket from 'ws';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createNexusApp } from '../app.js';
import { NexusStore } from '../db/store.js';
import { signToken } from '../auth/authService.js';
import { LocalStorageAdapter } from '../storage/mediaStorage.js';
import { RealtimeHub } from './wsHub.js';

it('authenticates real WebSocket connections and isolates organization events', async () => {
  const store = new NexusStore(null);
  const hub = new RealtimeHub(store);
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-ws-test-'));
  const { app, transfers } = createNexusApp({ store, hub, storage: new LocalStorageAdapter(temp) });
  const server = http.createServer(app);
  hub.attach(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address() as { port: number };
  const url = `ws://127.0.0.1:${address.port}/ws`;
  const sockets: WebSocket[] = [];
  try {
    const open = async (userId: string) => {
      const socket = new WebSocket(`${url}?token=${signToken(store.getUserById(userId)!)}`);
      sockets.push(socket);
      const connected = once(socket, 'message');
      await once(socket, 'open');
      expect(JSON.parse(String((await connected)[0])).type).toBe('connected');
      return socket;
    };
    const admin = await open('u_admin');
    const dana = await open('u_dana');
    const danaEvents: string[] = [];
    dana.on('message', (data) => danaEvents.push(String(data)));
    const event = once(admin, 'message');
    const message = store.getMessagesForConversation('conv_31').find((m) => m.direction !== 'sys')!;
    const response = await fetch(`http://127.0.0.1:${address.port}/api/conversations/conv_31/messages/${message.id}/reaction`, {
      method: 'PUT',
      headers: { authorization: `Bearer ${signToken(store.getUserById('u_admin')!)}`, 'content-type': 'application/json' },
      body: JSON.stringify({ emoji: '🔥' }),
    });
    expect(response.status).toBe(200);
    expect(JSON.parse(String((await event)[0]))).toMatchObject({
      type: 'message:reaction', organizationId: 'org_sales', payload: { userId: 'u_admin', emoji: '🔥', messageId: message.id },
    });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(danaEvents).toEqual([]);
    const unauthorized = new WebSocket(`${url}?token=invalid`);
    sockets.push(unauthorized);
    const close = await once(unauthorized, 'close');
    expect(close[0]).toBe(4401);
  } finally {
    sockets.forEach((socket) => socket.terminate());
    transfers.dispose();
    hub.close();
    server.close();
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
