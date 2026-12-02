export const MAX_VIDEO_DURATION_SECONDS = 20;

export interface VideoInspectionResult {
  durationSeconds: number;
  thumbnailDataUrl: string | null;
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

export function formatDurationShort(seconds?: number | null): string {
  if (!seconds || !Number.isFinite(seconds)) return '0:00';
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
