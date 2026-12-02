import type { CoreStore as NexusStore } from '../db/coreStore.js';
import type { RealtimeHub } from '../realtime/wsHub.js';
import type { Message, TransferRequest, User } from '../types.js';

export const TRANSFER_TIMEOUT_MS = 15_000;

function nowTimeLabel(): string {
  return new Date().toTimeString().slice(0, 5);
}

export class TransferService {
  private readonly store: NexusStore;
  private readonly hub: RealtimeHub;
  private readonly timers = new Map<string, NodeJS.Timeout>();

  constructor(store: NexusStore, hub: RealtimeHub) {
    this.store = store;
    this.hub = hub;
  }

  /**
   * Authoritatively sweep expired transfer requests using server clock.
   */
  sweepExpired() {
    const now = Date.now();
    for (const req of this.store.getAllPendingTransfers()) {
      if (now >= req.expiresAt) {
        this.expireTransfer(req.id);
      }
    }
  }

  private scheduleExpiration(req: TransferRequest) {
    const existing = this.timers.get(req.id);
    if (existing) clearTimeout(existing);
    const delay = Math.max(0, req.expiresAt - Date.now()) + 50;
    const timer = setTimeout(() => {
      this.timers.delete(req.id);
      this.expireTransfer(req.id);
    }, delay);
    timer.unref?.();
    this.timers.set(req.id, timer);
  }

  private clearTimer(transferId: string) {
    const timer = this.timers.get(transferId);
    if (timer) {
      clearTimeout(timer);
      this.timers.delete(transferId);
    }
  }

  requestTransfer(params: {
    conversationId: string;
    fromUser: User;
    toUserId: string;
    timeoutMs?: number;
  }): { transfer?: TransferRequest; error?: string; status?: number } {
    this.sweepExpired();
    const conv = this.store.getConversationById(params.conversationId);
    if (!conv) return { error: 'Диалог не найден.', status: 404 };

    const toUser = this.store.getUserById(params.toUserId);
    if (!toUser) return { error: 'Сотрудник не найден.', status: 404 };

    if (!this.store.getMembership(conv.organizationId, toUser.id)) {
      return { error: 'Выбранный сотрудник не имеет доступа к этой организации.', status: 403 };
    }

    if (conv.ownerUserId === toUser.id) {
      return { error: 'Этот сотрудник уже отвечает за диалог.', status: 400 };
    }

    const existingPending = this.store.getPendingTransferForConversation(conv.id);
    if (existingPending) {
      return {
        error: `Передача сотруднику ${existingPending.toUserName} уже ожидает подтверждения.`,
        status: 409,
      };
    }

    const timeout = params.timeoutMs ?? TRANSFER_TIMEOUT_MS;
    const nowIso = new Date().toISOString();
    const req: TransferRequest = {
      id: `tr_${crypto.randomUUID().slice(0, 12)}`,
      conversationId: conv.id,
      organizationId: conv.organizationId,
      fromUserId: params.fromUser.id,
      fromUserName: params.fromUser.name,
      toUserId: toUser.id,
      toUserName: toUser.name,
      status: 'pending',
      createdAt: nowIso,
      expiresAt: Date.now() + timeout,
      resolvedAt: null,
    };

    this.store.addTransferRequest(req);
    this.store.addTransferAudit({
      id: `taud_${crypto.randomUUID().slice(0, 12)}`,
      transferRequestId: req.id,
      conversationId: conv.id,
      organizationId: conv.organizationId,
      fromUserId: params.fromUser.id,
      fromUserName: params.fromUser.name,
      toUserId: toUser.id,
      toUserName: toUser.name,
      outcome: 'requested',
      actorUserId: params.fromUser.id,
      timestamp: nowIso,
      details: `${params.fromUser.name} запросил(а) передачу диалога сотруднику ${toUser.name} (15 сек)`,
    });

    this.scheduleExpiration(req);
    this.hub.broadcastToOrg(conv.organizationId, 'transfer:requested', {
      transfer: req,
      conversationId: conv.id,
    });
    return { transfer: req };
  }

  acceptTransfer(
    transferId: string,
    actor: User
  ): { transfer?: TransferRequest; message?: Message; error?: string; status?: number } {
    this.sweepExpired();
    const req = this.store.getTransferById(transferId);
    if (!req) return { error: 'Запрос на передачу не найден.', status: 404 };
    if (req.status !== 'pending') {
      return {
        error:
          req.status === 'expired'
            ? 'Срок подтверждения передачи (15 сек) истёк.'
            : 'Запрос на передачу уже обработан.',
        status: 409,
      };
    }

    // Only the intended recipient (or org admin for operational override) may accept
    const orgRole = this.store.getMembership(req.organizationId, actor.id)?.role;
    if (actor.id !== req.toUserId && orgRole !== 'admin') {
      return { error: 'Подтвердить передачу может только назначенный сотрудник.', status: 403 };
    }

    if (Date.now() >= req.expiresAt) {
      this.expireTransfer(req.id);
      return { error: 'Срок подтверждения передачи (15 сек) истёк.', status: 409 };
    }

    this.clearTimer(req.id);
    const nowIso = new Date().toISOString();
    this.store.updateTransferRequest(req.id, { status: 'accepted', resolvedAt: nowIso });

    // Remove ALL previous visible transfer notifications from timeline (only latest stays visible!)
    this.store.removeTransferNotificationsForConversation(req.conversationId);

    const sysMsg: Message = {
      id: `msg_${crypto.randomUUID().slice(0, 12)}`,
      conversationId: req.conversationId,
      organizationId: req.organizationId,
      direction: 'sys',
      systemType: 'transfer',
      text: `Диалог передан сотруднику: ${req.toUserName}`,
      createdAt: nowIso,
      timeLabel: nowTimeLabel(),
    };
    this.store.addMessage(sysMsg);

    const updatedConv = this.store.updateConversation(req.conversationId, {
      ownerUserId: req.toUserId,
      ownerName: req.toUserName,
      lastActivityLabel: sysMsg.timeLabel,
    });

    this.store.addTransferAudit({
      id: `taud_${crypto.randomUUID().slice(0, 12)}`,
      transferRequestId: req.id,
      conversationId: req.conversationId,
      organizationId: req.organizationId,
      fromUserId: req.fromUserId,
      fromUserName: req.fromUserName,
      toUserId: req.toUserId,
      toUserName: req.toUserName,
      outcome: 'accepted',
      actorUserId: actor.id,
      timestamp: nowIso,
      details: `${req.toUserName} принял(а) диалог (ответственный обновлён)`,
    });

    this.hub.broadcastToOrg(req.organizationId, 'transfer:accepted', {
      transfer: req,
      conversation: updatedConv,
      message: sysMsg,
    });
    return { transfer: req, message: sysMsg };
  }

  rejectTransfer(
    transferId: string,
    actor: User
  ): { transfer?: TransferRequest; error?: string; status?: number } {
    this.sweepExpired();
    const req = this.store.getTransferById(transferId);
    if (!req) return { error: 'Запрос на передачу не найден.', status: 404 };
    if (req.status !== 'pending') {
      return { error: 'Запрос на передачу уже завершён.', status: 409 };
    }

    const orgRole = this.store.getMembership(req.organizationId, actor.id)?.role;
    if (actor.id !== req.toUserId && actor.id !== req.fromUserId && orgRole !== 'admin') {
      return { error: 'Нет прав для отклонения этой передачи.', status: 403 };
    }

    this.clearTimer(req.id);
    const nowIso = new Date().toISOString();
    this.store.updateTransferRequest(req.id, { status: 'rejected', resolvedAt: nowIso });

    // Responsibility MUST remain unchanged on rejection!
    this.store.addTransferAudit({
      id: `taud_${crypto.randomUUID().slice(0, 12)}`,
      transferRequestId: req.id,
      conversationId: req.conversationId,
      organizationId: req.organizationId,
      fromUserId: req.fromUserId,
      fromUserName: req.fromUserName,
      toUserId: req.toUserId,
      toUserName: req.toUserName,
      outcome: 'rejected',
      actorUserId: actor.id,
      timestamp: nowIso,
      details: `Передача сотруднику ${req.toUserName} отклонена (${actor.name}). Прежний ответственный сохранён.`,
    });

    this.hub.broadcastToOrg(req.organizationId, 'transfer:rejected', {
      transfer: req,
      conversationId: req.conversationId,
    });
    return { transfer: req };
  }

  expireTransfer(transferId: string): TransferRequest | null {
    const req = this.store.getTransferById(transferId);
    if (!req || req.status !== 'pending') return null;

    this.clearTimer(req.id);
    const nowIso = new Date().toISOString();
    this.store.updateTransferRequest(req.id, { status: 'expired', resolvedAt: nowIso });

    // Responsibility MUST remain unchanged on expiration!
    this.store.addTransferAudit({
      id: `taud_${crypto.randomUUID().slice(0, 12)}`,
      transferRequestId: req.id,
      conversationId: req.conversationId,
      organizationId: req.organizationId,
      fromUserId: req.fromUserId,
      fromUserName: req.fromUserName,
      toUserId: req.toUserId,
      toUserName: req.toUserName,
      outcome: 'expired',
      actorUserId: null,
      timestamp: nowIso,
      details: `Истекли 15 секунд ожидания подтверждения от ${req.toUserName}. Прежний ответственный сохранён.`,
    });

    this.hub.broadcastToOrg(req.organizationId, 'transfer:expired', {
      transfer: req,
      conversationId: req.conversationId,
    });
    return req;
  }

  dispose() {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
  }
}
