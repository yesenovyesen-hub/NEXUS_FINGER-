import crypto from 'node:crypto';
import { describe, it, expect } from 'vitest';
import { verifyGoogleIdToken, type GoogleJwk } from './googleAuth.js';

function b64u(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function makeSignedToken(
  privateKey: crypto.KeyObject,
  kid: string,
  payload: Record<string, unknown>
): string {
  const headerEnc = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid }));
  const payloadEnc = b64u(JSON.stringify(payload));
  const sig = crypto.sign('RSA-SHA256', Buffer.from(`${headerEnc}.${payloadEnc}`), privateKey);
  return `${headerEnc}.${payloadEnc}.${b64u(sig)}`;
}

describe('verifyGoogleIdToken (RS256 JWKS)', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pubJwk = publicKey.export({ format: 'jwk' }) as { n: string; e: string };
  const jwks: GoogleJwk[] = [{ kty: 'RSA', alg: 'RS256', use: 'sig', kid: 'test-kid-1', n: pubJwk.n, e: pubJwk.e }];
  const jwksProvider = async () => jwks;
  const clientId = '12345-test.apps.googleusercontent.com';

  it('verifies a valid Google ID token and extracts identity', async () => {
    const now = Math.floor(Date.now() / 1000);
    const token = makeSignedToken(privateKey, 'test-kid-1', {
      iss: 'https://accounts.google.com',
      aud: clientId,
      sub: 'google-sub-999',
      email: 'Alex@Gmail.com',
      email_verified: true,
      name: 'Алексей',
      picture: 'https://lh3.googleusercontent.com/a/demo',
      exp: now + 3600,
    });

    const verified = await verifyGoogleIdToken(token, clientId, { jwksProvider, nowSeconds: now });
    expect(verified).toEqual({
      sub: 'google-sub-999',
      email: 'alex@gmail.com',
      emailVerified: true,
      name: 'Алексей',
      picture: 'https://lh3.googleusercontent.com/a/demo',
    });
  });

  it('rejects wrong audience, expired tokens, and unverified emails', async () => {
    const now = Math.floor(Date.now() / 1000);
    const wrongAud = makeSignedToken(privateKey, 'test-kid-1', {
      iss: 'https://accounts.google.com',
      aud: 'other-client-id',
      sub: 'g1',
      email: 'a@b.com',
      email_verified: true,
      exp: now + 3600,
    });
    await expect(verifyGoogleIdToken(wrongAud, clientId, { jwksProvider, nowSeconds: now })).rejects.toThrow();

    const expired = makeSignedToken(privateKey, 'test-kid-1', {
      iss: 'https://accounts.google.com',
      aud: clientId,
      sub: 'g1',
      email: 'a@b.com',
      email_verified: true,
      exp: now - 120,
    });
    await expect(verifyGoogleIdToken(expired, clientId, { jwksProvider, nowSeconds: now })).rejects.toThrow();

    const unverified = makeSignedToken(privateKey, 'test-kid-1', {
      iss: 'https://accounts.google.com',
      aud: clientId,
      sub: 'g1',
      email: 'a@b.com',
      email_verified: false,
      exp: now + 3600,
    });
    await expect(verifyGoogleIdToken(unverified, clientId, { jwksProvider, nowSeconds: now })).rejects.toThrow();
  });
});
