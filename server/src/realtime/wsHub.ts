import type { Server as HttpServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { verifyToken } from '../auth/authService.js';
import type { NexusStore } from '../db/store.js';

export interface WsEvent {
  type:
    | 'connected'
    | 'presence:updated'
    | 'typing'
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
  isAlive: boolean;
}

export class RealtimeHub {
  private wss: WebSocketServer | null = null;
  private clients = new Set<AuthedSocket>();
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private readonly store: NexusStore;

  constructor(store: NexusStore) {
    this.store = store;
  }

  isUserOnline(userId: string): boolean {
    for (const c of this.clients) {
      if (c.userId === userId && c.ws.readyState === WebSocket.OPEN) {
        return true;
      }
    }
    return false;
  }

  getOnlineUserIds(): string[] {
    const ids = new Set<string>();
    for (const c of this.clients) {
      if (c.ws.readyState === WebSocket.OPEN) {
        ids.add(c.userId);
      }
    }
    return [...ids];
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

      const wasOnline = this.isUserOnline(payload.sub);
      const client: AuthedSocket = { ws, userId: payload.sub, isAlive: true };
      this.clients.add(client);

      ws.on('pong', () => {
        client.isAlive = true;
      });

      ws.send(
        JSON.stringify({
          type: 'connected',
          payload: { userId: payload.sub, onlineUserIds: this.getOnlineUserIds() },
          timestamp: new Date().toISOString(),
        } satisfies WsEvent)
      );

      if (!wasOnline) {
        const deliveredConvs = this.store.markMessagesDeliveredForUser(payload.sub);
        for (const conv of deliveredConvs) {
          if (Array.isArray(conv.participantIds)) {
            const recipients = conv.participantIds.filter((id) => id !== payload.sub);
            if (recipients.length > 0) {
              this.broadcastToUsers(
                recipients,
                'conversation:updated',
                { conversationId: conv.id },
                conv.organizationId
              );
            }
          }
        }
        const peerIds = this.store.getPeerUserIdsForUser(payload.sub);
        if (peerIds.length > 0) {
          this.broadcastToUsers(peerIds, 'presence:updated', {
            userId: payload.sub,
            online: true,
          });
        }
      }

      ws.on('message', (raw) => {
        try {
          const parsed = JSON.parse(String(raw)) as { type?: string; conversationId?: string };
          if (parsed?.type === 'typing' && typeof parsed.conversationId === 'string') {
            const conv = this.store.getConversationById(parsed.conversationId);
            if (!conv || !this.store.hasConversationAccess(conv, client.userId)) return;
            const sender = this.store.getUserById(client.userId);
            const typingPayload = {
              conversationId: conv.id,
              userId: client.userId,
              userName: sender?.name || 'Собеседник',
            };
            if (Array.isArray(conv.participantIds) && conv.participantIds.length > 0) {
              const recipients = conv.participantIds.filter((id) => id !== client.userId);
              this.broadcastToUsers(recipients, 'typing', typingPayload, conv.organizationId);
            } else {
              this.broadcastToOrg(conv.organizationId, 'typing', typingPayload);
            }
          }
        } catch {
          // ignore malformed client frames
        }
      });

      const handleDisconnect = () => {
        this.clients.delete(client);
        if (!this.isUserOnline(payload.sub)) {
          const lastSeenAt = new Date().toISOString();
          this.store.updateUser(payload.sub, { lastSeenAt });
          const peerIds = this.store.getPeerUserIdsForUser(payload.sub);
          if (peerIds.length > 0) {
            this.broadcastToUsers(peerIds, 'presence:updated', {
              userId: payload.sub,
              online: false,
              lastSeenAt,
            });
          }
        }
      };

      ws.on('close', handleDisconnect);
      ws.on('error', handleDisconnect);
    });

    // Heartbeat to detect dropped mobile sockets
    this.heartbeatTimer = setInterval(() => {
      for (const client of this.clients) {
        if (!client.isAlive) {
          client.ws.terminate();
          this.clients.delete(client);
          continue;
        }
        client.isAlive = false;
        try {
          client.ws.ping();
        } catch {
          // ignore
        }
      }
    }, 25_000);
    this.heartbeatTimer.unref?.();
  }

  broadcastToUsers(userIds: string[], type: WsEvent['type'], payload: unknown, organizationId?: string) {
    const targets = new Set(userIds);
    const event: WsEvent = {
      type,
      ...(organizationId ? { organizationId } : {}),
      payload,
      timestamp: new Date().toISOString(),
    };
    const serialized = JSON.stringify(event);
    for (const client of this.clients) {
      if (client.ws.readyState !== WebSocket.OPEN) continue;
      if (targets.has(client.userId)) {
        client.ws.send(serialized);
      }
    }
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
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    this.wss?.close();
    this.clients.clear();
  }
}
