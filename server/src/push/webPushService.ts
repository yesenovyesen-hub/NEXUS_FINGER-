import crypto from 'node:crypto';
import type { NexusStore } from '../db/store.js';
import type { PushSubscriptionRecord, VapidKeyPair } from '../types.js';

export interface WebPushPayload {
  title: string;
  body: string;
  conversationId?: string;
  tag?: string;
  timestamp?: number;
}

export function toBase64Url(buf: Buffer | Uint8Array): string {
  return Buffer.from(buf)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

export function fromBase64Url(str: string): Buffer {
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + pad;
  return Buffer.from(b64, 'base64');
}

/**
 * Generates an uncompressed P-256 VAPID key pair (RFC 8292) using Node's built-in crypto.
 */
export function generateVapidKeys(subject = process.env.VAPID_SUBJECT || 'mailto:notifications@nexus.local'): VapidKeyPair {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const pubJwk = publicKey.export({ format: 'jwk' }) as { x: string; y: string };
  const privJwk = privateKey.export({ format: 'jwk' }) as { d: string };
  const uncompressedPub = Buffer.concat([Buffer.from([0x04]), fromBase64Url(pubJwk.x), fromBase64Url(pubJwk.y)]);
  return {
    publicKey: toBase64Url(uncompressedPub),
    privateKey: privJwk.d,
    subject,
  };
}

function createVapidPrivateKeyObject(keys: VapidKeyPair): crypto.KeyObject {
  const pubBytes = fromBase64Url(keys.publicKey);
  if (pubBytes.length !== 65 || pubBytes[0] !== 0x04) {
    throw new Error('Invalid VAPID public key format (expected 65-byte uncompressed P-256 point).');
  }
  const x = toBase64Url(pubBytes.subarray(1, 33));
  const y = toBase64Url(pubBytes.subarray(33, 65));
  return crypto.createPrivateKey({
    key: {
      kty: 'EC',
      crv: 'P-256',
      x,
      y,
      d: keys.privateKey,
    },
    format: 'jwk',
  });
}

/**
 * Builds the RFC 8292 `Authorization: vapid t=..., k=...` header signed with ES256.
 */
export function buildVapidAuthHeader(endpoint: string, keys: VapidKeyPair, ttlSeconds = 12 * 3600): string {
  const audience = new URL(endpoint).origin;
  const header = toBase64Url(Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = toBase64Url(Buffer.from(JSON.stringify({ aud: audience, exp, sub: keys.subject })));
  const signingInput = `${header}.${payload}`;
  const privateKeyObj = createVapidPrivateKeyObject(keys);
  const sig = crypto.sign('sha256', Buffer.from(signingInput), {
    key: privateKeyObj,
    dsaEncoding: 'ieee-p1363',
  });
  const jwt = `${signingInput}.${toBase64Url(sig)}`;
  return `vapid t=${jwt}, k=${keys.publicKey}`;
}

/**
 * Encrypts a Web Push payload according to RFC 8291 & RFC 8188 (`aes128gcm`).
 */
export function encryptWebPushPayload(
  plaintext: Buffer,
  userPublicKeyBase64Url: string,
  authSecretBase64Url: string
): Buffer {
  const userPublicKey = fromBase64Url(userPublicKeyBase64Url);
  const authSecret = fromBase64Url(authSecretBase64Url);
  if (userPublicKey.length !== 65 || userPublicKey[0] !== 0x04) {
    throw new Error('Invalid push subscription p256dh public key.');
  }
  if (authSecret.length !== 16) {
    throw new Error('Invalid push subscription auth secret.');
  }

  const localEcdh = crypto.createECDH('prime256v1');
  localEcdh.generateKeys();
  const asPublic = localEcdh.getPublicKey();
  const ecdhSecret = localEcdh.computeSecret(userPublicKey);
  const salt = crypto.randomBytes(16);

  // RFC 8291 Section 3.3: IKM = HKDF(salt=auth_secret, ikm=ecdh_secret, info="WebPush: info\0" || ua_pub || as_pub, L=32)
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0', 'ascii'), userPublicKey, asPublic]);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', ecdhSecret, authSecret, keyInfo, 32));

  // RFC 8188: CEK & NONCE
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0', 'ascii'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0', 'ascii'), 12));

  // Append final record delimiter 0x02
  const padded = Buffer.concat([plaintext, Buffer.from([0x02])]);
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const ciphertext = Buffer.concat([cipher.update(padded), cipher.final(), cipher.getAuthTag()]);

  // RFC 8188 header: salt(16) || rs(4, BE=4096) || idlen(1=65) || asPublic(65)
  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096, 0);
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, ciphertext]);
}

export class WebPushService {
  private readonly store: NexusStore;

  constructor(store: NexusStore) {
    this.store = store;
  }

  getVapidKeys(): VapidKeyPair {
    const envPub = process.env.VAPID_PUBLIC_KEY?.trim();
    const envPriv = process.env.VAPID_PRIVATE_KEY?.trim();
    const envSub = process.env.VAPID_SUBJECT?.trim() || 'mailto:notifications@nexus.local';
    if (envPub && envPriv) {
      return { publicKey: envPub, privateKey: envPriv, subject: envSub };
    }

    const stored = this.store.getVapidKeys();
    if (stored?.publicKey && stored?.privateKey) {
      return stored;
    }

    const generated = generateVapidKeys(envSub);
    this.store.setVapidKeys(generated);
    return generated;
  }

  getPublicKey(): string {
    return this.getVapidKeys().publicKey;
  }

  async sendToSubscription(sub: PushSubscriptionRecord, payload: WebPushPayload): Promise<{ ok: boolean; status?: number; gone?: boolean; error?: string }> {
    if (process.env.NODE_ENV === 'test') {
      return { ok: true, status: 201 };
    }
    try {
      const keys = this.getVapidKeys();
      const bodyBytes = encryptWebPushPayload(
        Buffer.from(JSON.stringify(payload), 'utf8'),
        sub.keys.p256dh,
        sub.keys.auth
      );
      const authHeader = buildVapidAuthHeader(sub.endpoint, keys);
      const resp = await fetch(sub.endpoint, {
        method: 'POST',
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/octet-stream',
          'Content-Encoding': 'aes128gcm',
          TTL: '86400',
          Urgency: 'high',
        },
        body: new Uint8Array(bodyBytes),
      });

      if (resp.status === 404 || resp.status === 410) {
        this.store.removePushSubscription(sub.endpoint);
        return { ok: false, status: resp.status, gone: true };
      }
      if (!resp.ok) {
        const text = await resp.text().catch(() => '');
        return { ok: false, status: resp.status, error: text.slice(0, 180) };
      }
      return { ok: true, status: resp.status };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Push network error' };
    }
  }

  async sendToUsers(userIds: string[], payload: WebPushPayload): Promise<{ attempted: number; delivered: number }> {
    const uniqueUsers = [...new Set(userIds)];
    const subs = uniqueUsers.flatMap((uid) => this.store.getPushSubscriptionsForUser(uid));
    if (subs.length === 0) return { attempted: 0, delivered: 0 };

    const results = await Promise.all(subs.map((sub) => this.sendToSubscription(sub, payload)));
    const delivered = results.filter((r) => r.ok).length;
    return { attempted: subs.length, delivered };
  }
}
