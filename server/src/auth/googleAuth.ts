import crypto from 'node:crypto';

export interface VerifiedGoogleIdentity {
  sub: string;
  email: string;
  emailVerified: true;
  name: string;
  picture: string | null;
}

export interface GoogleJwk {
  kty: string;
  alg?: string;
  use?: string;
  kid: string;
  n: string;
  e: string;
}

const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const VALID_ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);

let jwksCache: { keys: GoogleJwk[]; expiresAt: number } | null = null;

function decodeBase64Url(str: string): Buffer {
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + pad;
  return Buffer.from(b64, 'base64');
}

async function fetchGoogleJwks(forceRefresh = false): Promise<GoogleJwk[]> {
  if (!forceRefresh && jwksCache && jwksCache.expiresAt > Date.now()) {
    return jwksCache.keys;
  }
  const resp = await fetch(GOOGLE_JWKS_URL);
  if (!resp.ok) {
    throw new Error(`Не удалось загрузить сертификаты Google (${resp.status}).`);
  }
  const data = (await resp.json()) as { keys?: GoogleJwk[] };
  if (!Array.isArray(data.keys) || data.keys.length === 0) {
    throw new Error('Сертификаты Google недоступны.');
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = /max-age=(\d+)/i.exec(cacheControl);
  const ttlMs = maxAgeMatch ? Math.max(60, Math.min(86_400, Number(maxAgeMatch[1]))) * 1000 : 3600_000;
  jwksCache = { keys: data.keys, expiresAt: Date.now() + ttlMs };
  return data.keys;
}

/**
 * Cryptographically verifies a Google Identity Services ID token (RS256) against Google's JWKS.
 */
export async function verifyGoogleIdToken(
  idToken: string,
  expectedClientId: string,
  options?: { jwksProvider?: (forceRefresh?: boolean) => Promise<GoogleJwk[]>; nowSeconds?: number }
): Promise<VerifiedGoogleIdentity> {
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Некорректный формат токена Google.');
  }
  const [headerEnc, payloadEnc, sigEnc] = parts;

  let header: { alg?: string; kid?: string };
  let payload: {
    iss?: string;
    aud?: string;
    sub?: string;
    email?: string;
    email_verified?: boolean | string;
    name?: string;
    picture?: string;
    exp?: number;
  };
  try {
    header = JSON.parse(decodeBase64Url(headerEnc).toString('utf8'));
    payload = JSON.parse(decodeBase64Url(payloadEnc).toString('utf8'));
  } catch {
    throw new Error('Не удалось прочитать токен Google.');
  }

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Неподдерживаемый алгоритм подписи токена Google.');
  }

  const getKeys = options?.jwksProvider ?? fetchGoogleJwks;
  let keys = await getKeys(false);
  let jwk = keys.find((k) => k.kid === header.kid && k.kty === 'RSA');
  if (!jwk) {
    keys = await getKeys(true);
    jwk = keys.find((k) => k.kid === header.kid && k.kty === 'RSA');
  }
  if (!jwk) {
    throw new Error('Ключ подписи Google не найден.');
  }

  const publicKey = crypto.createPublicKey({
    key: { kty: 'RSA', n: jwk.n, e: jwk.e },
    format: 'jwk',
  });
  const sigValid = crypto.verify(
    'RSA-SHA256',
    Buffer.from(`${headerEnc}.${payloadEnc}`),
    publicKey,
    decodeBase64Url(sigEnc)
  );
  if (!sigValid) {
    throw new Error('Подпись токена Google недействительна.');
  }

  if (!payload.iss || !VALID_ISSUERS.has(payload.iss)) {
    throw new Error('Неверный издатель токена Google.');
  }
  if (payload.aud !== expectedClientId) {
    throw new Error('Токен Google выдан для другого приложения.');
  }
  const nowSec = options?.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp < nowSec - 30) {
    throw new Error('Срок действия токена Google истёк. Повторите вход.');
  }
  const emailVerified = payload.email_verified === true || payload.email_verified === 'true';
  if (!emailVerified || !payload.email || !payload.sub) {
    throw new Error('Email в аккаунте Google не подтверждён.');
  }

  const email = payload.email.trim().toLowerCase();
  const fallbackName = email.split('@')[0] || 'Пользователь';
  return {
    sub: payload.sub,
    email,
    emailVerified: true,
    name: (payload.name || fallbackName).trim().slice(0, 60),
    picture: typeof payload.picture === 'string' && payload.picture.startsWith('https://') ? payload.picture : null,
  };
}
