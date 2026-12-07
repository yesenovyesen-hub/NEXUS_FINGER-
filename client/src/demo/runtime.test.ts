import { describe, it, expect, vi, afterEach, beforeAll } from 'vitest';
import { demoRequest, subscribeDemo } from './runtime';

afterEach(() => vi.useRealTimers());
beforeAll(() => {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) || null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) });
});
async function login(userId = 'u_admin') {
  const r = await demoRequest('/api/auth/login', { method: 'POST', body: JSON.stringify({ userId }) }) as { token: string };
  localStorage.setItem('nexus_2_token', r.token);
}
const post = (path: string, body = {}) => demoRequest(path, { method: 'POST', body: JSON.stringify(body) }) as Promise<any>;

describe('isolated public demo', () => {
  it('shares reaction and preference behavior without a backend', async () => {
    await login();
    const { messages } = await demoRequest('/api/conversations/conv_1/messages') as any;
    const message = messages.find((m: any) => m.direction !== 'sys');
    const events = vi.fn();
    const stop = subscribeDemo(events);
    const write = (method: string, path: string, body: unknown) => demoRequest(path, { method, body: JSON.stringify(body) }) as Promise<any>;
    const path = `/api/conversations/conv_1/messages/${message.id}/reaction`;
    try {
      await write('PATCH', '/api/preferences', { reactions: { quick: ['💡', '❤️', '🔥', '😂', '✅'] }, interface: { mode: 'combined' } });
      await write('PUT', path, { emoji: '👍' });
      await write('PUT', path, { emoji: '❤️' });
      const snapshot = await demoRequest('/api/conversations/conv_1/messages') as any;
      expect(snapshot.messages.find((m: any) => m.id === message.id).reactions).toEqual([{ userId: 'u_admin', emoji: '❤️' }]);
      expect(events).toHaveBeenCalledWith(expect.objectContaining({ type: 'message:reaction', organizationId: 'org_college' }));
      await expect(write('PUT', path, { emoji: 'bad' })).rejects.toThrow();
      await write('PUT', path, { emoji: null });
      expect((await demoRequest('/api/auth/me') as any).preferences.reactions.quick[0]).toBe('💡');
      await login('u_dana');
      expect((await demoRequest('/api/auth/me') as any).preferences.interface.mode).toBe('standard');
    } finally {
      stop();
    }
  });
  it('uses fictional data, no credential hashes and no real integration', async () => {
    await login();
    const health = await demoRequest('/api/health') as any;
    expect(health.whatsapp.configured).toBe(false);
    const { users } = await demoRequest('/api/auth/demo-users') as any;
    expect(users.every((u: any) => !('passwordHash' in u))).toBe(true);
    const { conversations } = await demoRequest('/api/organizations/org_college/conversations') as any;
    expect(conversations.filter((c: any) => !c.isGroup).every((c: any) => c.name.startsWith('Демо') && !c.phone)).toBe(true);
  });
  it('completes, rejects sending, reopens, pins, and persists domain changes', async () => {
    await login();
    await post('/api/conversations/conv_1/complete');
    await expect(post('/api/conversations/conv_1/messages', { text: 'blocked' })).rejects.toThrow();
    await post('/api/conversations/conv_1/reopen');
    const { message } = await post('/api/conversations/conv_1/messages', { text: 'Проверка 👍' });
    await post('/api/conversations/conv_1/pin', { messageId: message.id });
    const state = await demoRequest('/api/conversations/conv_1/messages') as any;
    expect(state.conversation.pinnedMessage.id).toBe(message.id);
    expect(state.messages.some((m: any) => m.text === 'Проверка 👍')).toBe(true);
  });
  it('enforces membership and a 15 second transfer deadline using the shared state machine', async () => {
    await login('u_dana');
    await expect(demoRequest('/api/organizations/org_sales/conversations')).rejects.toThrow();
    await login();
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    const { transfer } = await post('/api/conversations/conv_1/transfer', { toUserId: 'u_ablay' });
    expect(transfer.expiresAt - Date.now()).toBe(15000);
    await vi.advanceTimersByTimeAsync(15100);
    await expect(post(`/api/transfers/${transfer.id}/accept`)).rejects.toThrow();
    const state = await demoRequest('/api/conversations/conv_1/messages') as any;
    expect(state.pendingTransfer).toBeNull();
    expect(state.conversation.ownerUserId).toBe('u_admin');
  });
  it('simulates broadcasts only after explicit confirmation', async () => {
    await login();
    const path = '/api/organizations/org_college/broadcasts';
    await expect(post(path, { text: 'Тест', recipientConversationIds: ['conv_1'] })).rejects.toThrow();
    const { broadcast } = await post(path, { text: 'Тест', recipientConversationIds: ['conv_1'], confirmed: true, policyAccepted: true });
    expect(broadcast.mode).toBe('dev_simulated');
    expect(broadcast.recipients[0].status).toBe('local_simulated');
  });
});
