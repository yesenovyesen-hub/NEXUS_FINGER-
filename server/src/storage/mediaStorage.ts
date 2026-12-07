import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { Pool } from 'pg';

export interface StoredObject {
  storageDriver: 'local' | 's3' | 'postgres';
  storageKey: string;
  sizeBytes: number;
}

export interface MediaStorageAdapter {
  readonly driver: 'local' | 's3' | 'postgres';
  put(buffer: Buffer, ext: string, mimeType: string): Promise<StoredObject>;
  getStream(storageKey: string): fs.ReadStream | null;
  getBuffer(storageKey: string): Promise<Buffer | null>;
  delete(storageKey: string): Promise<void>;
}

export class LocalStorageAdapter implements MediaStorageAdapter {
  readonly driver = 'local' as const;
  private readonly baseDir: string;

  constructor(baseDir: string) {
    this.baseDir = path.resolve(baseDir);
    fs.mkdirSync(this.baseDir, { recursive: true });
  }

  private safePath(storageKey: string): string {
    const clean = path.basename(storageKey);
    return path.join(this.baseDir, clean);
  }

  async put(buffer: Buffer, ext: string): Promise<StoredObject> {
    const safeExt = ext.replace(/[^a-zA-Z0-9.]/g, '').slice(0, 12) || '.bin';
    const key = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${safeExt.startsWith('.') ? safeExt : '.' + safeExt}`;
    const target = this.safePath(key);
    await fs.promises.writeFile(target, buffer);
    return {
      storageDriver: 'local',
      storageKey: key,
      sizeBytes: buffer.byteLength,
    };
  }

  getStream(storageKey: string): fs.ReadStream | null {
    const target = this.safePath(storageKey);
    if (!fs.existsSync(target)) return null;
    return fs.createReadStream(target);
  }

  async getBuffer(storageKey: string): Promise<Buffer | null> {
    const target = this.safePath(storageKey);
    if (!fs.existsSync(target)) return null;
    return fs.promises.readFile(target);
  }

  async delete(storageKey: string): Promise<void> {
    const target = this.safePath(storageKey);
    if (fs.existsSync(target)) {
      await fs.promises.unlink(target);
    }
  }
}

export interface S3AdapterConfig {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function encodeRfc3986(str: string): string {
  return encodeURIComponent(str).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

/**
 * Zero-dependency S3 / Cloudflare R2 storage adapter using standard AWS SigV4 over fetch.
 */
export class S3StorageAdapter implements MediaStorageAdapter {
  readonly driver = 's3' as const;
  readonly config: S3AdapterConfig;

  constructor(config: S3AdapterConfig) {
    this.config = config;
  }

  private buildObjectRequest(method: 'PUT' | 'GET' | 'DELETE', storageKey: string, body?: Buffer, contentType?: string) {
    const cleanKey = path.basename(storageKey);
    const endpoint = this.config.endpoint.replace(/\/+$/, '');
    const baseUrl = new URL(endpoint);
    const canonicalUri = `/${encodeRfc3986(this.config.bucket)}/${encodeRfc3986(cleanKey)}`;
    const url = `${baseUrl.origin}${canonicalUri}`;

    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);
    const payloadHash = sha256Hex(body ?? Buffer.alloc(0));

    const headerEntries: Array<[string, string]> = [
      ['host', baseUrl.host],
      ['x-amz-content-sha256', payloadHash],
      ['x-amz-date', amzDate],
    ];
    if (contentType) {
      headerEntries.push(['content-type', contentType]);
    }
    headerEntries.sort((a, b) => a[0].localeCompare(b[0]));

    const canonicalHeaders = headerEntries.map(([k, v]) => `${k}:${v}\n`).join('');
    const signedHeaders = headerEntries.map(([k]) => k).join(';');
    const canonicalRequest = [method, canonicalUri, '', canonicalHeaders, signedHeaders, payloadHash].join('\n');

    const credentialScope = `${dateStamp}/${this.config.region}/s3/aws4_request`;
    const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\n');

    const kDate = hmacSha256(`AWS4${this.config.secretAccessKey}`, dateStamp);
    const kRegion = hmacSha256(kDate, this.config.region);
    const kService = hmacSha256(kRegion, 's3');
    const kSigning = hmacSha256(kService, 'aws4_request');
    const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

    const headers: Record<string, string> = {
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
      Authorization: `AWS4-HMAC-SHA256 Credential=${this.config.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    };
    if (contentType) {
      headers['content-type'] = contentType;
    }

    return { url, headers, cleanKey };
  }

  async put(buffer: Buffer, ext: string, mimeType: string): Promise<StoredObject> {
    const safeExt = ext.replace(/[^a-zA-Z0-9.]/g, '').slice(0, 12) || '.bin';
    const key = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${safeExt.startsWith('.') ? safeExt : '.' + safeExt}`;
    const { url, headers } = this.buildObjectRequest('PUT', key, buffer, mimeType || 'application/octet-stream');
    const resp = await fetch(url, { method: 'PUT', headers, body: new Uint8Array(buffer) });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw new Error(`S3/R2 upload failed (${resp.status}): ${errText.slice(0, 200)}`);
    }
    return {
      storageDriver: 's3',
      storageKey: key,
      sizeBytes: buffer.byteLength,
    };
  }

  getStream(): fs.ReadStream | null {
    return null;
  }

  async getBuffer(storageKey: string): Promise<Buffer | null> {
    const { url, headers } = this.buildObjectRequest('GET', storageKey);
    const resp = await fetch(url, { method: 'GET', headers });
    if (resp.status === 404) return null;
    if (!resp.ok) {
      throw new Error(`S3/R2 download failed (${resp.status})`);
    }
    const ab = await resp.arrayBuffer();
    return Buffer.from(ab);
  }

  async delete(storageKey: string): Promise<void> {
    const { url, headers } = this.buildObjectRequest('DELETE', storageKey);
    const resp = await fetch(url, { method: 'DELETE', headers });
    if (!resp.ok && resp.status !== 404) {
      throw new Error(`S3/R2 delete failed (${resp.status})`);
    }
  }
}

/**
 * Durable 100% Free-Tier PostgreSQL BYTEA storage adapter (stores uploaded media in `media_blobs` table).
 */
export class PostgresMediaStorageAdapter implements MediaStorageAdapter {
  readonly driver = 'postgres' as const;
  private readonly pool: Pool;

  constructor(pool: Pool) {
    this.pool = pool;
  }

  async put(buffer: Buffer, ext: string, mimeType: string): Promise<StoredObject> {
    const safeExt = ext.replace(/[^a-zA-Z0-9.]/g, '').slice(0, 12) || '.bin';
    const key = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${safeExt.startsWith('.') ? safeExt : '.' + safeExt}`;
    await this.pool.query(
      `INSERT INTO media_blobs (storage_key, mime_type, size_bytes, data)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (storage_key) DO UPDATE SET data = EXCLUDED.data, size_bytes = EXCLUDED.size_bytes`,
      [key, mimeType || 'application/octet-stream', buffer.byteLength, buffer]
    );
    return {
      storageDriver: 'postgres',
      storageKey: key,
      sizeBytes: buffer.byteLength,
    };
  }

  getStream(): fs.ReadStream | null {
    return null;
  }

  async getBuffer(storageKey: string): Promise<Buffer | null> {
    const cleanKey = path.basename(storageKey);
    const res = await this.pool.query<{ data: Buffer }>(
      'SELECT data FROM media_blobs WHERE storage_key = $1',
      [cleanKey]
    );
    return res.rows[0]?.data ?? null;
  }

  async delete(storageKey: string): Promise<void> {
    const cleanKey = path.basename(storageKey);
    await this.pool.query('DELETE FROM media_blobs WHERE storage_key = $1', [cleanKey]);
  }
}

export function createMediaStorage(localDir: string, pgPool?: Pool | null): MediaStorageAdapter {
  if (
    process.env.MEDIA_STORAGE_DRIVER === 's3' &&
    process.env.S3_ENDPOINT &&
    process.env.S3_BUCKET &&
    process.env.S3_ACCESS_KEY_ID &&
    process.env.S3_SECRET_ACCESS_KEY
  ) {
    return new S3StorageAdapter({
      endpoint: process.env.S3_ENDPOINT,
      region: process.env.S3_REGION || 'auto',
      bucket: process.env.S3_BUCKET,
      accessKeyId: process.env.S3_ACCESS_KEY_ID,
      secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
    });
  }
  if (pgPool && process.env.MEDIA_STORAGE_DRIVER !== 'local') {
    return new PostgresMediaStorageAdapter(pgPool);
  }
  return new LocalStorageAdapter(localDir);
}

/**
 * Pure-Node binary video duration parser for MP4/MOV (`mvhd` atom) and WebM/MKV (EBML Info/Duration).
 * Provides authoritative server-side video duration inspection without external ffmpeg binaries.
 */
export function extractMp4DurationSeconds(buf: Buffer): number | null {
  const mvhdSig = Buffer.from('mvhd');
  const idx = buf.indexOf(mvhdSig);
  if (idx === -1 || idx + 28 > buf.length) return null;
  const version = buf[idx + 4];
  if (version === 0 && idx + 24 <= buf.length) {
    const timeScale = buf.readUInt32BE(idx + 16);
    const duration = buf.readUInt32BE(idx + 20);
    if (timeScale > 0) return Number((duration / timeScale).toFixed(2));
  } else if (version === 1 && idx + 36 <= buf.length) {
    const timeScale = buf.readUInt32BE(idx + 24);
    const durationHigh = buf.readUInt32BE(idx + 28);
    const durationLow = buf.readUInt32BE(idx + 32);
    const duration = durationHigh * 2 ** 32 + durationLow;
    if (timeScale > 0) return Number((duration / timeScale).toFixed(2));
  }
  return null;
}

function readEbmlVint(buf: Buffer, offset: number): { value: number; length: number } | null {
  if (offset >= buf.length) return null;
  const first = buf[offset];
  let mask = 0x80;
  let length = 1;
  while (length <= 8 && (first & mask) === 0) {
    mask >>= 1;
    length++;
  }
  if (length > 8 || offset + length > buf.length) return null;
  let value = first & (mask - 1);
  for (let i = 1; i < length; i++) {
    value = value * 256 + buf[offset + i];
  }
  return { value, length };
}

export function extractWebmDurationSeconds(buf: Buffer): number | null {
  // Check EBML header magic 0x1A 0x45 0xDF 0xA3
  if (buf.length < 16 || buf[0] !== 0x1a || buf[1] !== 0x45 || buf[2] !== 0xdf || buf[3] !== 0xa3) {
    return null;
  }
  let timecodeScale = 1_000_000; // default 1ms in ns
  // Scan for TimecodeScale (0x2A 0xD7 0xB1) and Duration (0x44 0x89) within first 64KB
  const limit = Math.min(buf.length - 12, 65536);
  let durationRaw: number | null = null;

  for (let i = 4; i < limit; i++) {
    if (buf[i] === 0x2a && buf[i + 1] === 0xd7 && buf[i + 2] === 0xb1) {
      const sz = readEbmlVint(buf, i + 3);
      if (sz && sz.value >= 1 && sz.value <= 8 && i + 3 + sz.length + sz.value <= buf.length) {
        let val = 0;
        for (let b = 0; b < sz.value; b++) {
          val = val * 256 + buf[i + 3 + sz.length + b];
        }
        if (val > 0) timecodeScale = val;
      }
    }
    if (buf[i] === 0x44 && buf[i + 1] === 0x89) {
      const sz = readEbmlVint(buf, i + 2);
      if (sz && (sz.value === 4 || sz.value === 8)) {
        const dataOffset = i + 2 + sz.length;
        if (dataOffset + sz.value <= buf.length) {
          durationRaw = sz.value === 4 ? buf.readFloatBE(dataOffset) : buf.readDoubleBE(dataOffset);
          break;
        }
      }
    }
  }
  if (durationRaw === null || !Number.isFinite(durationRaw) || durationRaw <= 0) return null;
  const seconds = (durationRaw * timecodeScale) / 1e9;
  return Number(seconds.toFixed(2));
}

export function parseVideoDurationSeconds(buf: Buffer, mimeType: string): number | null {
  if (mimeType.includes('mp4') || mimeType.includes('quicktime')) {
    return extractMp4DurationSeconds(buf);
  }
  if (mimeType.includes('webm') || mimeType.includes('matroska')) {
    return extractWebmDurationSeconds(buf);
  }
  return extractMp4DurationSeconds(buf) ?? extractWebmDurationSeconds(buf);
}

export function isValidWebpBuffer(buf: Buffer): boolean {
  return (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  );
}

export function isAnimatedWebpBuffer(buf: Buffer): boolean {
  if (!isValidWebpBuffer(buf)) return false;
  return buf.indexOf(Buffer.from('ANIM')) !== -1 || buf.indexOf(Buffer.from('ANMF')) !== -1;
}
