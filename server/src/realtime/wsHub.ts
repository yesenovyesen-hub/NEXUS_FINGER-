import type { Server as HttpServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { verifyToken } from '../auth/authService.js';
import type { NexusStore } from '../db/store.js';

export interface WsEvent {
  type:
    | 'connected'
    | 'message:new'
    | 'message:updated'
    | 'message:reaction'
    | 'conversation:updated'
    | 'transfer:requested'
    | 'transfer:accepted'
    | 'transfer:rejected'
    | 'transfer:expired'
    | 'organization:updated'
    | 'broadcast:completed';
  organizationId?: string;
  payload: unknown;
  timestamp: string;
}

interface AuthedSocket {
  ws: WebSocket;
  userId: string;
}

export class RealtimeHub {
  private wss: WebSocketServer | null = null;
  private clients = new Set<AuthedSocket>();
  private readonly store: NexusStore;

  constructor(store: NexusStore) {
    this.store = store;
  }

  attach(server: HttpServer) {
    this.wss = new WebSocketServer({ server, path: '/ws' });
    this.wss.on('connection', (ws, req) => {
      const url = new URL(req.url || '/ws', 'http://localhost');
      const token = url.searchParams.get('token') || '';
      const payload = verifyToken(token);
      if (!payload) {
        ws.close(4401, 'Unauthorized');
        return;
      }
      const client: AuthedSocket = { ws, userId: payload.sub };
      this.clients.add(client);

      ws.send(
        JSON.stringify({
          type: 'connected',
          payload: { userId: payload.sub },
          timestamp: new Date().toISOString(),
        } satisfies WsEvent)
      );

      ws.on('close', () => {
        this.clients.delete(client);
      });
      ws.on('error', () => {
        this.clients.delete(client);
      });
    });
  }

  broadcastToOrg(organizationId: string, type: WsEvent['type'], payload: unknown) {
    const event: WsEvent = {
      type,
      organizationId,
      payload,
      timestamp: new Date().toISOString(),
    };
    const serialized = JSON.stringify(event);
    for (const client of this.clients) {
      if (client.ws.readyState !== WebSocket.OPEN) continue;
      if (this.store.getMembership(organizationId, client.userId)) {
        client.ws.send(serialized);
      }
    }
  }

  broadcastToAllAuthorized(type: WsEvent['type'], payload: unknown) {
    const event: WsEvent = {
      type,
      payload,
      timestamp: new Date().toISOString(),
    };
    const serialized = JSON.stringify(event);
    for (const client of this.clients) {
      if (client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(serialized);
      }
    }
  }

  close() {
    this.wss?.close();
    this.clients.clear();
  }
}
