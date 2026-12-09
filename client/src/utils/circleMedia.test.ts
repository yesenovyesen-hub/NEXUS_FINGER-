import { describe, expect, it } from 'vitest';
import type { MediaAttachment, Message } from '../types';
import {
  isCircleAttachment,
  isCircleFileName,
  normalizeConversationPreview,
  resolveMessageVideoNote,
} from './circleMedia';

const baseAttachment: MediaAttachment = {
  id: 'att_1',
  organizationId: 'org_1',
  kind: 'document',
  fileName: 'circle-1796732968329.webm',
  mimeType: 'application/octet-stream',
  sizeBytes: 250000,
  durationSeconds: 5,
  url: '/api/media/att_1',
  createdAt: '2026-12-09T10:00:00.000Z',
};

describe('circleMedia helpers', () => {
  it('detects circle filenames across mobile and desktop video extensions', () => {
    expect(isCircleFileName('circle-1796732968329.webm')).toBe(true);
    expect(isCircleFileName('circle-1796734658989.mp4')).toBe(true);
    expect(isCircleFileName('circle-1796734658989.mov')).toBe(true);
    expect(isCircleFileName('circle-1796734658989.m4v')).toBe(true);
    expect(isCircleFileName('circle-1796734658989.3gp')).toBe(true);
    expect(isCircleFileName('report-2026.pdf')).toBe(false);
    expect(isCircleFileName('video.mp4')).toBe(false);
  });

  it('detects legacy document and video circle attachments', () => {
    expect(isCircleAttachment(baseAttachment)).toBe(true);
    expect(isCircleAttachment({ ...baseAttachment, kind: 'video', fileName: 'circle-123.mp4' })).toBe(true);
    expect(isCircleAttachment({ ...baseAttachment, fileName: 'clip.mp4', isVideoNote: true })).toBe(true);
    expect(isCircleAttachment({ ...baseAttachment, fileName: 'invoice.pdf' })).toBe(false);
  });

  it('resolves videoNote payload from either native videoNote or legacy attachment', () => {
    const legacyMsg: Message = {
      id: 'm_1',
      conversationId: 'c_1',
      organizationId: 'org_1',
      direction: 'in',
      text: '',
      attachment: baseAttachment,
      createdAt: '2026-12-09T10:00:00.000Z',
      timeLabel: '12:29',
    };
    expect(resolveMessageVideoNote(legacyMsg)).toEqual({
      url: '/api/media/att_1',
      durationSeconds: 5,
      mimeType: 'application/octet-stream',
    });

    const nativeMsg: Message = {
      ...legacyMsg,
      attachment: null,
      videoNote: { url: '/api/media/att_2', durationSeconds: 8, mimeType: 'video/mp4' },
    };
    expect(resolveMessageVideoNote(nativeMsg)).toEqual({
      url: '/api/media/att_2',
      durationSeconds: 8,
      mimeType: 'video/mp4',
    });
  });

  it('normalizes legacy sidebar preview text for circles', () => {
    expect(normalizeConversationPreview('Файл: circle-1796734658989.webm')).toBe('Видеокружок');
    expect(normalizeConversationPreview('Yessen: Файл: circle-1796734658989.mp4')).toBe('Yessen: Видеокружок');
    expect(normalizeConversationPreview('Файл: contract.pdf')).toBe('Файл: contract.pdf');
    expect(normalizeConversationPreview('')).toBe('');
  });
});
