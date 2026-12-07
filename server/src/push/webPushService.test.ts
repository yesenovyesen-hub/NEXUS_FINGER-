import crypto from 'node:crypto';
import { describe, it, expect } from 'vitest';
import {
  buildVapidAuthHeader,
  encryptWebPushPayload,
  fromBase64Url,
  generateVapidKeys,
  toBase64Url,
} from './webPushService.js';

describe('WebPushService RFC 8291 & RFC 8292 cryptography', () => {
  it('generates valid P-256 VAPID keys and signs verifiable ES256 JWT headers', () => {
    const keys = generateVapidKeys('mailto:test@nexus.local');
    const pubRaw = fromBase64Url(keys.publicKey);
    expect(pubRaw.length).toBe(65);
    expect(pubRaw[0]).toBe(0x04);

    const header = buildVapidAuthHeader('https://fcm.googleapis.com/fcm/send/demo-token', keys);
    expect(header.startsWith('vapid t=')).toBe(true);
    const match = /^vapid t=([^,]+), k=(.+)$/.exec(header);
    expect(match).not.toBeNull();
    const jwt = match![1];
    expect(match![2]).toBe(keys.publicKey);

    const [hEnc, pEnc, sigEnc] = jwt.split('.');
    const pubKeyObj = crypto.createPublicKey({
      key: {
        kty: 'EC',
        crv: 'P-256',
        x: toBase64Url(pubRaw.subarray(1, 33)),
        y: toBase64Url(pubRaw.subarray(33, 65)),
      },
      format: 'jwk',
    });
    const verified = crypto.verify(
      'sha256',
      Buffer.from(`${hEnc}.${pEnc}`),
      { key: pubKeyObj, dsaEncoding: 'ieee-p1363' },
      fromBase64Url(sigEnc)
    );
    expect(verified).toBe(true);
  });

  it('encrypts aes128gcm payload that decrypts cleanly with recipient ECDH key + auth secret', () => {
    const uaEcdh = crypto.createECDH('prime256v1');
    uaEcdh.generateKeys();
    const uaPub = uaEcdh.getPublicKey();
    const authSecret = crypto.randomBytes(16);

    const original = JSON.stringify({ title: 'Алексей', body: 'Привет из NEXUS!', conversationId: 'conv_1' });
    const encryptedBody = encryptWebPushPayload(
      Buffer.from(original, 'utf8'),
      toBase64Url(uaPub),
      toBase64Url(authSecret)
    );

    // Parse RFC 8188 header
    const salt = encryptedBody.subarray(0, 16);
    const rs = encryptedBody.readUInt32BE(16);
    const idLen = encryptedBody[20];
    expect(rs).toBe(4096);
    expect(idLen).toBe(65);
    const asPub = encryptedBody.subarray(21, 21 + idLen);
    const ciphertextWithTag = encryptedBody.subarray(21 + idLen);

    // Recipient decrypts using their private key
    const sharedSecret = uaEcdh.computeSecret(asPub);
    const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0', 'ascii'), uaPub, asPub]);
    const ikm = Buffer.from(crypto.hkdfSync('sha256', sharedSecret, authSecret, keyInfo, 32));
    const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0', 'ascii'), 16));
    const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0', 'ascii'), 12));

    const ciphertext = ciphertextWithTag.subarray(0, ciphertextWithTag.length - 16);
    const authTag = ciphertextWithTag.subarray(ciphertextWithTag.length - 16);
    const decipher = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);

    // Last byte is RFC 8188 final-record delimiter 0x02
    expect(decrypted[decrypted.length - 1]).toBe(0x02);
    expect(decrypted.subarray(0, decrypted.length - 1).toString('utf8')).toBe(original);
  });
});
