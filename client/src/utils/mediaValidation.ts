export const MAX_VIDEO_DURATION_SECONDS = 20;
export const MAX_UPLOAD_SIZE_MB = 25;
export const MAX_UPLOAD_SIZE_BYTES = MAX_UPLOAD_SIZE_MB * 1024 * 1024;

export const MEDIA_ACCEPT = 'image/*,video/*';
export const ALL_SUPPORTED_FILE_ACCEPT =
  'image/*,video/mp4,video/webm,video/quicktime,video/ogg,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.zip,.ppt,.pptx';

export type AttachmentFileKind = 'image' | 'video' | 'document';

export interface VideoInspectionResult {
  durationSeconds: number;
  thumbnailDataUrl: string | null;
}

export interface ValidatedAttachmentFile {
  file: File;
  kind: AttachmentFileKind;
  durationSeconds?: number;
  thumbnailDataUrl?: string | null;
}

export function classifyAttachmentFile(file: File): AttachmentFileKind {
  const type = (file.type || '').toLowerCase();
  if (type.startsWith('image/')) return 'image';
  if (type.startsWith('video/')) return 'video';
  const ext = file.name.toLowerCase();
  if (/\.(png|jpe?g|webp|gif|svg|heic|heif|avif)$/.test(ext)) return 'image';
  if (/\.(mp4|webm|mov|ogv|ogg|m4v)$/.test(ext)) return 'video';
  return 'document';
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 Б';
  if (bytes < 1024) return `${bytes} Б`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.max(1, Math.round(kb))} КБ`;
  const mb = kb / 1024;
  return `${mb.toFixed(mb >= 10 ? 1 : 2)} МБ`;
}

export function inspectVideoFile(file: File): Promise<VideoInspectionResult> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    const cleanup = () => {
      URL.revokeObjectURL(url);
      video.removeAttribute('src');
      video.load();
    };

    const fail = (msg: string) => {
      cleanup();
      reject(new Error(msg));
    };

    video.onerror = () => fail('Не удалось прочитать видеофайл. Поддерживаются форматы MP4, WebM и MOV.');

    video.onloadedmetadata = () => {
      const dur = video.duration;
      if (!Number.isFinite(dur) || dur <= 0) {
        fail('Не удалось определить длительность видеофайла.');
        return;
      }
      if (dur > MAX_VIDEO_DURATION_SECONDS) {
        fail(
          `Видео длится ${Math.ceil(dur)} сек и превышает допустимый лимит ${MAX_VIDEO_DURATION_SECONDS} секунд. Выберите видео до ${MAX_VIDEO_DURATION_SECONDS} сек.`
        );
        return;
      }

      // Capture thumbnail frame
      video.currentTime = Math.min(0.4, dur / 3);
    };

    video.onseeked = () => {
      let thumb: string | null = null;
      try {
        const w = 160;
        const h = Math.max(90, Math.round((video.videoHeight / Math.max(1, video.videoWidth)) * w));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(video, 0, 0, w, h);
          thumb = canvas.toDataURL('image/jpeg', 0.72);
        }
      } catch {
        thumb = null;
      }
      const durationSeconds = Number(video.duration.toFixed(2));
      cleanup();
      resolve({ durationSeconds, thumbnailDataUrl: thumb });
    };

    video.src = url;
  });
}

export async function validateAttachmentFile(file: File): Promise<ValidatedAttachmentFile> {
  if (file.size > MAX_UPLOAD_SIZE_BYTES) {
    throw new Error(
      `Файл «${file.name}» (${formatFileSize(file.size)}) превышает лимит ${MAX_UPLOAD_SIZE_MB} МБ.`
    );
  }

  const kind = classifyAttachmentFile(file);
  if (kind === 'video') {
    const inspected = await inspectVideoFile(file);
    return {
      file,
      kind,
      durationSeconds: inspected.durationSeconds,
      thumbnailDataUrl: inspected.thumbnailDataUrl,
    };
  }

  return { file, kind };
}

export function formatDurationShort(seconds?: number | null): string {
  if (!seconds || !Number.isFinite(seconds)) return '0:00';
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
