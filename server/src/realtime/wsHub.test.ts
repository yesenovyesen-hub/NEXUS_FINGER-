import { it, expect } from 'vitest';
import http from 'node:http';
import { once } from 'node:events';
import WebSocket from 'ws';
import { NexusStore } from '../db/store.js';
import { signToken } from '../auth/authService.js';
import { RealtimeHub } from './wsHub.js';

it('authenticates real WebSocket connections and isolates organization events', async () => {
  const store = new NexusStore(null);
  const hub = new RealtimeHub(store);
  const server = http.createServer();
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
    hub.broadcastToOrg('org_sales', 'conversation:updated', { test: true });
    expect(JSON.parse(String((await event)[0])).organizationId).toBe('org_sales');
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(danaEvents).toEqual([]);
    const unauthorized = new WebSocket(`${url}?token=invalid`);
    sockets.push(unauthorized);
    const close = await once(unauthorized, 'close');
    expect(close[0]).toBe(4401);
  } finally {
    sockets.forEach((socket) => socket.terminate());
    hub.close();
    server.close();
  }
});
