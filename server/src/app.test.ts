import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { zipSync } from 'fflate';
import { createNexusApp } from './app.js';
import { NexusStore } from './db/store.js';
import { RealtimeHub } from './realtime/wsHub.js';
import { LocalStorageAdapter } from './storage/mediaStorage.js';

function makeSyntheticMp4WithDuration(durationSeconds: number): Buffer {
  // Minimal MP4 box containing an `mvhd` version 0 atom with timescale = 1000
  const buf = Buffer.alloc(64);
  buf.write('ftypisom', 4, 'ascii');
  buf.write('mvhd', 20, 'ascii');
  buf[24] = 0; // version 0
  buf.writeUInt32BE(1000, 36); // timescale = 1000
  buf.writeUInt32BE(Math.round(durationSeconds * 1000), 40); // duration
  return buf;
}

function makeMinimalValidWebp(): Buffer {
  // Minimal RIFF...WEBP header buffer
  const buf = Buffer.alloc(32);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(24, 4);
  buf.write('WEBP', 8, 'ascii');
  buf.write('VP8 ', 12, 'ascii');
  return buf;
}

describe('NEXUS 2.0 Backend API', () => {
  let tmpDir: string;
  let adminToken: string;
  let valeriyaToken: string;
  let danaToken: string;
  let ctx: ReturnType<typeof createNexusApp>;

  beforeEach(async () => {
    process.env.NODE_ENV = 'test';
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-test-'));
    const store = new NexusStore(path.join(tmpDir, 'db.json'));
    const hub = new RealtimeHub(store);
    const storage = new LocalStorageAdapter(path.join(tmpDir, 'uploads'));
    ctx = createNexusApp({ store, hub, storage });

    const loginAdmin = await request(ctx.app).post('/api/auth/login').send({ userId: 'u_admin' });
    adminToken = loginAdmin.body.token;
    const loginVal = await request(ctx.app).post('/api/auth/login').send({ userId: 'u_valeriya' });
    valeriyaToken = loginVal.body.token;
    const loginDana = await request(ctx.app).post('/api/auth/login').send({ userId: 'u_dana' });
    danaToken = loginDana.body.token;
  });

  afterEach(() => {
    ctx.transfers.dispose();
    ctx.hub.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('keeps one reaction per user, persists changes, and enforces conversation membership', async () => {
    const list = (id: string) => request(ctx.app).get(`/api/conversations/${id}/messages`).auth(adminToken, { type: 'bearer' });
    const initial = (await list('conv_1')).body.messages.find((m: { direction: string }) => m.direction !== 'sys');
    const pathFor = (id: string, messageId = initial.id) => `/api/conversations/${id}/messages/${messageId}/reaction`;
    const set = (emoji: unknown, token = adminToken, endpoint = pathFor('conv_1')) =>
      request(ctx.app).put(endpoint).auth(token, { type: 'bearer' }).send({ emoji, userId: 'ignored' });
    const broadcast = vi.spyOn(ctx.hub, 'broadcastToOrg');
    await set('👍').expect(200);
    await set('👍').expect(200);
    await set('🔥').expect(200);
    await set('🔥', valeriyaToken).expect(200);
    await set('text').expect(400);
    await set('👍🔥').expect(400);
    await set('👍', adminToken, pathFor('conv_2')).expect(404);
    const sales = (await list('conv_31')).body.messages.find((m: { direction: string }) => m.direction !== 'sys');
    await set('👍', danaToken, pathFor('conv_31', sales.id)).expect(403);
    expect(broadcast).toHaveBeenCalledWith('org_college', 'message:reaction', {
      conversationId: 'conv_1', messageId: initial.id, userId: 'u_valeriya', emoji: '🔥',
    });
    const persisted = new NexusStore(path.join(tmpDir, 'db.json')).getMessagesWithReactions('conv_1').find((m) => m.id === initial.id);
    expect(persisted?.text).toBe(initial.text);
    expect(persisted?.reactions).toEqual([{ userId: 'u_admin', emoji: '🔥' }, { userId: 'u_valeriya', emoji: '🔥' }]);
    await set(null).expect(200);
    const message = (await list('conv_1')).body.messages.find((m: { id: string }) => m.id === initial.id);
    expect(message.reactions).toEqual([{ userId: 'u_valeriya', emoji: '🔥' }]);
  });

  it('merges validated personalization and isolates it per user', async () => {
    const save = (body: unknown) => request(ctx.app).patch('/api/preferences').auth(adminToken, { type: 'bearer' }).send(body as object);
    await save({ interface: { mode: 'combined', widths: { sidebar: 300, inspector: 275 } }, reactions: { defaultEmoji: '👩🏽‍💻' } }).expect(200);
    await save({ interface: { sensitivity: 'high' }, reactions: { doubleClick: false } }).expect(200);
    await save({ reactions: { quick: ['👍', '👍', '🔥', '😂', '✅'] } }).expect(400);
    await save({ interface: { widths: { sidebar: 3, inspector: 275 } } }).expect(400);
    const me = async (token: string) => (await request(ctx.app).get('/api/auth/me').auth(token, { type: 'bearer' }).expect(200)).body.preferences;
    expect((await me(adminToken)).interface).toMatchObject({ mode: 'combined', sensitivity: 'high', widths: { sidebar: 300, inspector: 275 } });
    expect((await me(adminToken)).reactions).toMatchObject({ defaultEmoji: '👩🏽‍💻', doubleClick: false });
    expect((await me(danaToken)).interface.mode).toBe('standard');
  });

  it('blocks message sending in completed conversations and restores after reopen or incoming message', async () => {
    // conv_4 is seeded as done
    const blocked = await request(ctx.app)
      .post('/api/conversations/conv_4/messages')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ text: 'Попытка отправить в завершённый диалог' });
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe('CONVERSATION_COMPLETED');

    // Reopen restores sending
    const reopened = await request(ctx.app)
      .post('/api/conversations/conv_4/reopen')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(reopened.status).toBe(200);
    expect(reopened.body.conversation.status).toBe('open');

    const sent = await request(ctx.app)
      .post('/api/conversations/conv_4/messages')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ text: 'Диалог снова открыт' });
    expect(sent.status).toBe(201);

    // Complete again and verify incoming message auto-reopens
    await request(ctx.app).post('/api/conversations/conv_4/complete').set('Authorization', `Bearer ${adminToken}`);
    const inc = await request(ctx.app)
      .post('/api/conversations/conv_4/incoming')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ text: 'Есть ещё один вопрос' });
    expect(inc.status).toBe(201);
    expect(inc.body.reopened).toBe(true);
    expect(inc.body.conversation.status).toBe('open');
  });

  it('enforces single visible transfer notification, conflict prevention, rejection, and server-side expiration', async () => {
    // 1. Transfer conv_2 (currently owned by Валерия with 1 seeded transfer notification) to Аблай
    const req1 = await request(ctx.app)
      .post('/api/conversations/conv_2/transfer')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ toUserId: 'u_ablay', timeoutMs: 5000 });
    expect(req1.status).toBe(201);

    // Simultaneous conflicting transfer must be blocked
    const conflict = await request(ctx.app)
      .post('/api/conversations/conv_2/transfer')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ toUserId: 'u_erasyl', timeoutMs: 5000 });
    expect(conflict.status).toBe(409);

    // Owner must NOT have changed before acceptance
    const beforeAccept = await request(ctx.app)
      .get('/api/conversations/conv_2/messages')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(beforeAccept.body.conversation.ownerUserId).toBe('u_valeriya');

    // Accept transfer (by admin override or target)
    const loginAblay = await request(ctx.app).post('/api/auth/login').send({ userId: 'u_ablay' });
    const accepted = await request(ctx.app)
      .post(`/api/transfers/${req1.body.transfer.id}/accept`)
      .set('Authorization', `Bearer ${loginAblay.body.token}`);
    expect(accepted.status).toBe(200);
    expect(accepted.body.conversation.ownerUserId).toBe('u_ablay');

    // Only ONE visible transfer notification must exist in timeline, while audit keeps full history
    const afterAccept = await request(ctx.app)
      .get('/api/conversations/conv_2/messages')
      .set('Authorization', `Bearer ${adminToken}`);
    const transferNotifs = afterAccept.body.messages.filter(
      (m: { direction: string; systemType?: string }) => m.direction === 'sys' && m.systemType === 'transfer'
    );
    expect(transferNotifs).toHaveLength(1);
    expect(transferNotifs[0].text).toContain('Аблай');
    expect(afterAccept.body.transferAudit.length).toBeGreaterThanOrEqual(3);

    // 2. Reject transfer preserves owner
    const req2 = await request(ctx.app)
      .post('/api/conversations/conv_2/transfer')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ toUserId: 'u_valeriya', timeoutMs: 5000 });
    const rejected = await request(ctx.app)
      .post(`/api/transfers/${req2.body.transfer.id}/reject`)
      .set('Authorization', `Bearer ${valeriyaToken}`);
    expect(rejected.status).toBe(200);
    expect(rejected.body.conversation.ownerUserId).toBe('u_ablay');

    // 3. Server-side expiration preserves owner
    const req3 = await request(ctx.app)
      .post('/api/conversations/conv_2/transfer')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ toUserId: 'u_valeriya', timeoutMs: 500 });
    await new Promise((r) => setTimeout(r, 650));
    const expiredAccept = await request(ctx.app)
      .post(`/api/transfers/${req3.body.transfer.id}/accept`)
      .set('Authorization', `Bearer ${valeriyaToken}`);
    expect(expiredAccept.status).toBe(409);
    const afterExpire = await request(ctx.app)
      .get('/api/conversations/conv_2/messages')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(afterExpire.body.conversation.ownerUserId).toBe('u_ablay');
  });

  it('enforces 20-second video duration limit and supports range playback & pinning', async () => {
    // Reject 25s video
    const tooLong = makeSyntheticMp4WithDuration(25);
    const rejected = await request(ctx.app)
      .post('/api/organizations/org_college/media')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', tooLong, { filename: 'long.mp4', contentType: 'video/mp4' });
    expect(rejected.status).toBe(400);
    expect(rejected.body.code).toBe('VIDEO_DURATION_EXCEEDED');

    // Accept 12s video
    const validVid = makeSyntheticMp4WithDuration(12);
    const uploaded = await request(ctx.app)
      .post('/api/organizations/org_college/media')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', validVid, { filename: 'clip.mp4', contentType: 'video/mp4' });
    expect(uploaded.status).toBe(201);
    expect(uploaded.body.attachment.kind).toBe('video');
    expect(uploaded.body.attachment.durationSeconds).toBe(12);

    // Range request for seeking
    const rangeRes = await request(ctx.app)
      .get(`/api/media/${uploaded.body.attachment.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('Range', 'bytes=0-15');
    expect(rangeRes.status).toBe(206);
    expect(rangeRes.headers['content-range']).toBe(`bytes 0-15/${validVid.length}`);

    // Send & pin video message
    const sent = await request(ctx.app)
      .post('/api/conversations/conv_1/messages')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ text: 'Инструкция', attachmentId: uploaded.body.attachment.id });
    expect(sent.status).toBe(201);

    const pinned = await request(ctx.app)
      .post('/api/conversations/conv_1/pin')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ messageId: sent.body.message.id });
    expect(pinned.status).toBe(200);
    expect(pinned.body.pinnedMessageId).toBe(sent.body.message.id);
  });

  it('enforces RBAC for organizations and blocks unauthorized cross-organization access', async () => {
    // Dana is NOT a member of org_sales
    const crossOrg = await request(ctx.app)
      .get('/api/organizations/org_sales/conversations')
      .set('Authorization', `Bearer ${danaToken}`);
    expect(crossOrg.status).toBe(403);

    const crossConv = await request(ctx.app)
      .get('/api/conversations/conv_31/messages')
      .set('Authorization', `Bearer ${danaToken}`);
    expect(crossConv.status).toBe(403);

    // Employee Dana cannot create or archive organization
    const createDenied = await request(ctx.app)
      .post('/api/organizations')
      .set('Authorization', `Bearer ${danaToken}`)
      .send({ name: 'Неразрешённая' });
    expect(createDenied.status).toBe(403);

    // Admin creates, renames, and archives organization safely
    const created = await request(ctx.app)
      .post('/api/organizations')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Филиал Алматы', category: 'edu', description: 'Тестовый филиал' });
    expect(created.status).toBe(201);

    const orgId = created.body.organization.id;
    const renamed = await request(ctx.app)
      .patch(`/api/organizations/${orgId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Алматы Кампус' });
    expect(renamed.status).toBe(200);
    expect(renamed.body.organization.name).toBe('Алматы Кампус');

    const archived = await request(ctx.app)
      .delete(`/api/organizations/${orgId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(archived.status).toBe(200);
    expect(archived.body.organization.archived).toBe(true);
  });

  it('requires explicit confirmation for broadcasts and supports WhatsApp WebP/ZIP sticker import & favorites', async () => {
    // Broadcast without confirmation must fail
    const unconfirmed = await request(ctx.app)
      .post('/api/organizations/org_college/broadcasts')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ text: 'Напоминание', recipientConversationIds: ['conv_1'], confirmed: false, policyAccepted: true });
    expect(unconfirmed.status).toBe(400);

    // Confirmed broadcast succeeds in dev_simulated mode
    const confirmed = await request(ctx.app)
      .post('/api/organizations/org_college/broadcasts')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        text: 'Напоминание о родительском собрании в пятницу.',
        recipientConversationIds: ['conv_1', 'conv_3'],
        confirmed: true,
        policyAccepted: true,
      });
    expect(confirmed.status).toBe(201);
    expect(confirmed.body.broadcast.mode).toBe('dev_simulated');
    expect(confirmed.body.broadcast.recipientCount).toBe(2);

    // Import WhatsApp .wastickers / .zip archive with valid WebP
    const archiveBytes = Buffer.from(zipSync({ 'hello.webp': new Uint8Array(makeMinimalValidWebp()), 'ignore.txt': new Uint8Array([1, 2]) }));
    const imported = await request(ctx.app)
      .post('/api/stickers/import-whatsapp')
      .set('Authorization', `Bearer ${adminToken}`)
      .field('packName', 'Тест WA Пак')
      .attach('files', archiveBytes, { filename: 'pack.wastickers', contentType: 'application/zip' });
    expect(imported.status).toBe(201);
    expect(imported.body.imported).toHaveLength(1);

    const stickerId = imported.body.imported[0].id;
    const fav = await request(ctx.app)
      .post(`/api/stickers/${stickerId}/favorite`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(fav.status).toBe(200);
    expect(fav.body.isFavorite).toBe(true);

    // Theme persistence
    const pref = await request(ctx.app)
      .patch('/api/preferences')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ theme: 'dark' });
    expect(pref.status).toBe(200);
    expect(pref.body.preferences.theme).toBe('dark');
  });

  it('supports user registration, @username search, private 1-on-1 direct messaging, and strict participant isolation', async () => {
    const regA = await request(ctx.app).post('/api/auth/register').send({
      name: 'Алия Нур',
      username: 'aliya_nur',
      email: 'aliya@example.com',
      password: 'StrongPassword123!',
    });
    expect(regA.status).toBe(201);
    expect(regA.body.user.username).toBe('aliya_nur');

    const regB = await request(ctx.app).post('/api/auth/register').send({
      name: 'Тимур Бек',
      username: 'timur_bek',
      email: 'timur@example.com',
      password: 'StrongPassword456!',
    });
    expect(regB.status).toBe(201);

    const tokenA = regA.body.token as string;
    const tokenB = regB.body.token as string;

    // Login by @username works
    const loginB = await request(ctx.app).post('/api/auth/login').send({
      identifier: '@timur_bek',
      password: 'StrongPassword456!',
    });
    expect(loginB.status).toBe(200);

    // Search users finds Timur and excludes self
    const searchRes = await request(ctx.app)
      .get('/api/users/search?q=timur')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.users.some((u: { id: string }) => u.id === regB.body.user.id)).toBe(true);

    // Open direct chat between Aliya and Timur
    const dmRes = await request(ctx.app)
      .post('/api/chats/direct')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ targetUserId: regB.body.user.id });
    expect(dmRes.status).toBe(201);
    expect(dmRes.body.conversation.name).toBe('Тимур Бек');
    const dmId = dmRes.body.conversation.id as string;

    // Re-opening same DM reuses the same conversation
    const dmAgain = await request(ctx.app)
      .post('/api/chats/direct')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ targetUserId: regA.body.user.id });
    expect(dmAgain.status).toBe(200);
    expect(dmAgain.body.conversation.id).toBe(dmId);
    expect(dmAgain.body.conversation.name).toBe('Алия Нур');

    // Aliya sends a message to Timur
    const sendRes = await request(ctx.app)
      .post(`/api/conversations/${dmId}/messages`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ text: 'Привет, Тимур!' });
    expect(sendRes.status).toBe(201);
    expect(sendRes.body.message.direction).toBe('out');

    // Timur reads the conversation and sees the message as incoming ('in')
    const readB = await request(ctx.app)
      .get(`/api/conversations/${dmId}/messages?markRead=1`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(readB.status).toBe(200);
    expect(readB.body.messages[0].direction).toBe('in');
    expect(readB.body.messages[0].text).toBe('Привет, Тимур!');

    // Third user (Dana) MUST be blocked from reading their private DM
    const forbidden = await request(ctx.app)
      .get(`/api/conversations/${dmId}/messages`)
      .set('Authorization', `Bearer ${danaToken}`);
    expect(forbidden.status).toBe(403);

    // Voice audio upload + voice message + reply + edit + delete
    const voiceUpload = await request(ctx.app)
      .post('/api/organizations/org_college/media')
      .set('Authorization', `Bearer ${tokenA}`)
      .field('durationSeconds', '7')
      .attach('file', Buffer.from('OggS-fake-voice-bytes-for-test'), { filename: 'voice.webm', contentType: 'audio/webm' });
    expect(voiceUpload.status).toBe(201);
    expect(voiceUpload.body.attachment.kind).toBe('voice');

    const voiceSent = await request(ctx.app)
      .post(`/api/conversations/${dmId}/messages`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ text: '', attachmentId: voiceUpload.body.attachment.id, replyToMessageId: sendRes.body.message.id });
    expect(voiceSent.status).toBe(201);
    expect(voiceSent.body.message.voice.durationSeconds).toBe(7);
    expect(voiceSent.body.message.replyTo.id).toBe(sendRes.body.message.id);

    const edited = await request(ctx.app)
      .patch(`/api/conversations/${dmId}/messages/${sendRes.body.message.id}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ text: 'Привет, Тимур! (обновлено)' });
    expect(edited.status).toBe(200);
    expect(edited.body.message.text).toBe('Привет, Тимур! (обновлено)');
    expect(edited.body.message.editedAt).toBeTruthy();

    const deleted = await request(ctx.app)
      .delete(`/api/conversations/${dmId}/messages/${sendRes.body.message.id}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(deleted.status).toBe(200);
    expect(deleted.body.message.deletedAt).toBeTruthy();

    // Group creation + invite link + join + admin role + video note + remove + leave
    const grp = await request(ctx.app)
      .post('/api/chats/group')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ name: 'Проект NEXUS', description: 'Обсуждение релиза', memberUserIds: [regB.body.user.id] });
    expect(grp.status).toBe(201);
    const grpId = grp.body.conversation.id as string;
    expect(grp.body.conversation.description).toBe('Обсуждение релиза');

    const membersRes = await request(ctx.app)
      .get(`/api/chats/${grpId}/participants`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(membersRes.status).toBe(200);
    expect(membersRes.body.participants).toHaveLength(2);

    const inviteRes = await request(ctx.app)
      .post(`/api/chats/${grpId}/invite-link`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({});
    expect(inviteRes.status).toBe(200);
    expect(inviteRes.body.inviteCode).toBeTruthy();

    // Dana joins group via invite link
    const joinRes = await request(ctx.app)
      .post(`/api/chats/join/${inviteRes.body.inviteCode}`)
      .set('Authorization', `Bearer ${danaToken}`);
    expect(joinRes.status).toBe(201);
    expect(joinRes.body.joined).toBe(true);

    // Owner promotes Timur to admin, then admin removes Dana
    const promoteRes = await request(ctx.app)
      .patch(`/api/chats/${grpId}/participants/${regB.body.user.id}/role`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ isAdmin: true });
    expect(promoteRes.status).toBe(200);
    expect(promoteRes.body.isAdmin).toBe(true);

    const videoNoteUp = await request(ctx.app)
      .post('/api/organizations/org_college/media')
      .set('Authorization', `Bearer ${tokenA}`)
      .field('durationSeconds', '5')
      .field('mediaPurpose', 'video_note')
      .attach('file', makeSyntheticMp4WithDuration(5), { filename: 'circle.mp4', contentType: 'video/mp4' });
    expect(videoNoteUp.status).toBe(201);

    const videoNoteSent = await request(ctx.app)
      .post(`/api/conversations/${grpId}/messages`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ text: '', attachmentId: videoNoteUp.body.attachment.id, isVideoNote: true });
    expect(videoNoteSent.status).toBe(201);
    expect(videoNoteSent.body.message.videoNote.durationSeconds).toBe(5);

    // Admin can remove a member from the group
    const kickRes = await request(ctx.app)
      .delete(`/api/chats/${grpId}/participants/u_dana`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(kickRes.status).toBe(200);

    const leaveRes = await request(ctx.app)
      .post(`/api/chats/${grpId}/leave`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(leaveRes.status).toBe(200);
    expect(leaveRes.body.left).toBe(true);

    // Org-level group (isGroup: true without channelType: 'group') also attributes sender & direction per account
    const orgGroup = await request(ctx.app)
      .post('/api/organizations/org_college/conversations')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Амина Тест', isGroup: true, memberCount: 2 });
    expect(orgGroup.status).toBe(201);
    const orgGroupId = orgGroup.body.conversation.id as string;

    const msgFromAdmin = await request(ctx.app)
      .post(`/api/conversations/${orgGroupId}/messages`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ text: 'Привет от админа' });
    expect(msgFromAdmin.status).toBe(201);
    expect(msgFromAdmin.body.message.direction).toBe('out');

    const msgFromValeriya = await request(ctx.app)
      .post(`/api/conversations/${orgGroupId}/messages`)
      .set('Authorization', `Bearer ${valeriyaToken}`)
      .send({ text: 'Привет от Валерии' });
    expect(msgFromValeriya.status).toBe(201);
    expect(msgFromValeriya.body.message.direction).toBe('out');

    const valeriyaView = await request(ctx.app)
      .get(`/api/conversations/${orgGroupId}/messages?markRead=1`)
      .set('Authorization', `Bearer ${valeriyaToken}`);
    expect(valeriyaView.status).toBe(200);
    expect(valeriyaView.body.messages[0].direction).toBe('in');
    expect(valeriyaView.body.messages[0].senderName).toBeTruthy();
    expect(valeriyaView.body.messages[0].senderInitials).toBeTruthy();
    expect(valeriyaView.body.messages[1].direction).toBe('out');
    expect(valeriyaView.body.conversation.lastMessageDirection).toBe('out');

    const adminView = await request(ctx.app)
      .get(`/api/conversations/${orgGroupId}/messages`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminView.status).toBe(200);
    expect(adminView.body.messages[0].direction).toBe('out');
    expect(adminView.body.messages[0].deliveryStatus).toBe('read');
    expect(adminView.body.messages[1].direction).toBe('in');
    expect(adminView.body.messages[1].senderName).toBeTruthy();
    expect(adminView.body.conversation.lastMessageDirection).toBe('in');
    expect(adminView.body.conversation.lastMessagePreview).toContain(': Привет от Валерии');

    // Lightweight POST /read endpoint marks messages read without returning full history
    const lightRead = await request(ctx.app)
      .post(`/api/conversations/${orgGroupId}/read`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(lightRead.status).toBe(200);
    expect(lightRead.body.readChanged).toBe(true);

    // Android-style video circle uploaded with application/octet-stream MUST stay a videoNote (never document)
    const androidCircleUpload = await request(ctx.app)
      .post('/api/organizations/org_college/media')
      .set('Authorization', `Bearer ${adminToken}`)
      .field('durationSeconds', '4')
      .field('mediaPurpose', 'video_note')
      .attach('file', Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x02, 0x03, 0x04]), {
        filename: 'circle-1796732968329.webm',
        contentType: 'application/octet-stream',
      });
    expect(androidCircleUpload.status).toBe(201);
    expect(androidCircleUpload.body.attachment.kind).toBe('video');
    expect(androidCircleUpload.body.attachment.mimeType).toBe('video/webm');
    expect(androidCircleUpload.body.attachment.isVideoNote).toBe(true);

    const androidCircleMsg = await request(ctx.app)
      .post(`/api/conversations/${orgGroupId}/messages`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ text: '', attachmentId: androidCircleUpload.body.attachment.id, isVideoNote: true });
    expect(androidCircleMsg.status).toBe(201);
    expect(androidCircleMsg.body.message.videoNote).toBeTruthy();
    expect(androidCircleMsg.body.message.videoNote.durationSeconds).toBe(4);
    expect(androidCircleMsg.body.message.attachment).toBeNull();
  });
});
