import type { MediaAttachment, Message } from '../types';

const CIRCLE_FILE_RE = /^circle-\d+\.(webm|mp4|mov|m4v|mkv|3gp|ogv)$/i;
const LEGACY_CIRCLE_PREVIEW_RE = /(^|:\s*)Файл:\s*circle-\d+\.(webm|mp4|mov|m4v|mkv|3gp|ogv)$/i;

export function isCircleFileName(fileName?: string | null): boolean {
  if (!fileName) return false;
  return CIRCLE_FILE_RE.test(fileName.trim());
}

export function isCircleAttachment(attachment?: (MediaAttachment & { isVideoNote?: boolean }) | null): boolean {
  if (!attachment) return false;
  if (attachment.isVideoNote) return true;
  return isCircleFileName(attachment.fileName);
}

export function resolveMessageVideoNote(
  msg: Message
): { url: string; durationSeconds: number; mimeType?: string } | null {
  if (msg.videoNote) return msg.videoNote;
  if (isCircleAttachment(msg.attachment)) {
    return {
      url: msg.attachment!.url,
      durationSeconds: Math.max(1, Math.round(msg.attachment!.durationSeconds || 5)),
      mimeType: msg.attachment!.mimeType,
    };
  }
  return null;
}

export function normalizeConversationPreview(preview?: string | null): string {
  if (!preview) return '';
  if (LEGACY_CIRCLE_PREVIEW_RE.test(preview.trim())) {
    return preview.trim().replace(LEGACY_CIRCLE_PREVIEW_RE, '$1Видеокружок');
  }
  return preview;
}
