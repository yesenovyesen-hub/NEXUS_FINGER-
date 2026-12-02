import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export interface StoredObject {
  storageDriver: 'local' | 's3';
  storageKey: string;
  sizeBytes: number;
}

export interface MediaStorageAdapter {
  readonly driver: 'local' | 's3';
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

/**
 * S3 / Cloudflare R2 storage adapter architecture.
 * Ready for production wiring via @aws-sdk/client-s3 when S3 credentials are approved.
 */
export class S3StorageAdapter implements MediaStorageAdapter {
  readonly driver = 's3' as const;
  readonly config: S3AdapterConfig;

  constructor(config: S3AdapterConfig) {
    this.config = config;
  }

  async put(): Promise<StoredObject> {
    throw new Error('S3StorageAdapter требует установки @aws-sdk/client-s3 и настройки S3_* переменных окружения.');
  }

  getStream(): fs.ReadStream | null {
    return null;
  }

  async getBuffer(): Promise<Buffer | null> {
    return null;
  }

  async delete(): Promise<void> {
    throw new Error('S3StorageAdapter не настроен.');
  }
}

export function createMediaStorage(localDir: string): MediaStorageAdapter {
  if (process.env.MEDIA_STORAGE_DRIVER === 's3' && process.env.S3_BUCKET && process.env.S3_ACCESS_KEY_ID) {
    return new S3StorageAdapter({
      endpoint: process.env.S3_ENDPOINT || '',
      region: process.env.S3_REGION || 'auto',
      bucket: process.env.S3_BUCKET,
      accessKeyId: process.env.S3_ACCESS_KEY_ID,
      secretAccessKey: process.env.S3_SECRET_ACCESS_KEY || '',
    });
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
