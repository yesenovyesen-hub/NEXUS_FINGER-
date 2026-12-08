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

it('tracks 3-state delivery receipts (sent -> delivered on online -> read) and conversation list metadata', async () => {
  const store = new NexusStore(null);
  const hub = new RealtimeHub(store);
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-ws-receipts-'));
  const { app, transfers } = createNexusApp({ store, hub, storage: new LocalStorageAdapter(temp) });
  const server = http.createServer(app);
  hub.attach(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;
  const wsUrl = `ws://127.0.0.1:${address.port}/ws`;
  const sockets: WebSocket[] = [];

  try {
    const tokenA = signToken(store.getUserById('u_admin')!);
    const tokenB = signToken(store.getUserById('u_dana')!);

    const open = async (token: string) => {
      const socket = new WebSocket(`${wsUrl}?token=${token}`);
      sockets.push(socket);
      const connected = once(socket, 'message');
      await once(socket, 'open');
      expect(JSON.parse(String((await connected)[0])).type).toBe('connected');
      return socket;
    };

    // Create direct chat between u_admin and u_dana
    const dmRes = await fetch(`${baseUrl}/api/chats/direct`, {
      method: 'POST',
      headers: { authorization: `Bearer ${tokenA}`, 'content-type': 'application/json' },
      body: JSON.stringify({ targetUserId: 'u_dana' }),
    });
    expect(dmRes.status).toBe(201);
    const { conversation: dm } = (await dmRes.json()) as { conversation: { id: string } };

    // 1. Sender connects, recipient (u_dana) is OFFLINE -> status must be 'sent' (1 check)
    const sockA = await open(tokenA);
    const msg1Res = await fetch(`${baseUrl}/api/conversations/${dm.id}/messages`, {
      method: 'POST',
      headers: { authorization: `Bearer ${tokenA}`, 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'Привет, ты в сети?' }),
    });
    expect(msg1Res.status).toBe(201);
    const msg1Data = (await msg1Res.json()) as {
      message: { id: string; deliveryStatus: string };
      conversation: { lastMessageDirection: string; lastMessageDeliveryStatus: string; lastMessagePreview: string };
    };
    expect(msg1Data.message.deliveryStatus).toBe('sent');
    expect(msg1Data.conversation.lastMessageDirection).toBe('out');
    expect(msg1Data.conversation.lastMessageDeliveryStatus).toBe('sent');
    expect(msg1Data.conversation.lastMessagePreview).toBe('Привет, ты в сети?');

    // 2. Recipient comes ONLINE -> pending 'sent' message upgrades to 'delivered' (2 checks) and notifies sender
    const deliveryNotice = new Promise<void>((resolve) => {
      const onMsg = (raw: WebSocket.RawData) => {
        const ev = JSON.parse(String(raw)) as { type?: string; payload?: { conversationId?: string } };
        if (ev.type === 'conversation:updated' && ev.payload?.conversationId === dm.id) {
          sockA.off('message', onMsg);
          resolve();
        }
      };
      sockA.on('message', onMsg);
    });
    await open(tokenB);
    await deliveryNotice;

    const afterOnline = await fetch(`${baseUrl}/api/conversations/${dm.id}/messages?markRead=0`, {
      headers: { authorization: `Bearer ${tokenA}` },
    });
    const afterOnlineData = (await afterOnline.json()) as {
      messages: Array<{ id: string; deliveryStatus: string }>;
      conversation: { lastMessageDeliveryStatus: string };
    };
    expect(afterOnlineData.messages[0].deliveryStatus).toBe('delivered');
    expect(afterOnlineData.conversation.lastMessageDeliveryStatus).toBe('delivered');

    // 3. Sending a second message while recipient is ONLINE -> immediately 'delivered' (2 checks)
    const msg2Res = await fetch(`${baseUrl}/api/conversations/${dm.id}/messages`, {
      method: 'POST',
      headers: { authorization: `Bearer ${tokenA}`, 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'Вижу, что в сети!' }),
    });
    const msg2Data = (await msg2Res.json()) as { message: { deliveryStatus: string } };
    expect(msg2Data.message.deliveryStatus).toBe('delivered');

    // 4. Recipient reads the chat -> upgrades to 'read' (2 green checks)
    const readRes = await fetch(`${baseUrl}/api/conversations/${dm.id}/messages?markRead=1`, {
      headers: { authorization: `Bearer ${tokenB}` },
    });
    expect(readRes.status).toBe(200);
    const readData = (await readRes.json()) as { conversation: { lastMessageDirection: string } };
    expect(readData.conversation.lastMessageDirection).toBe('in');

    const afterRead = await fetch(`${baseUrl}/api/conversations/${dm.id}/messages?markRead=0`, {
      headers: { authorization: `Bearer ${tokenA}` },
    });
    const afterReadData = (await afterRead.json()) as {
      messages: Array<{ deliveryStatus: string }>;
      conversation: { lastMessageDirection: string; lastMessageDeliveryStatus: string };
    };
    expect(afterReadData.messages.every((m) => m.deliveryStatus === 'read')).toBe(true);
    expect(afterReadData.conversation.lastMessageDirection).toBe('out');
    expect(afterReadData.conversation.lastMessageDeliveryStatus).toBe('read');
  } finally {
    sockets.forEach((socket) => socket.terminate());
    transfers.dispose();
    hub.close();
    server.close();
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
