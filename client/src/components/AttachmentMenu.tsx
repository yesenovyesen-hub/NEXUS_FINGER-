import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Camera,
  FileArchive,
  FileSpreadsheet,
  FileText,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Paperclip,
  Plus,
  Send,
  X,
} from 'lucide-react';
import { resolveAssetUrl } from '../api/client';
import {
  ALL_SUPPORTED_FILE_ACCEPT,
  MEDIA_ACCEPT,
  formatDurationShort,
  formatFileSize,
  validateAttachmentFile,
  type AttachmentFileKind,
  type ValidatedAttachmentFile,
} from '../utils/mediaValidation';
import type { MediaAttachment } from '../types';

export interface MobileQueuedItem extends ValidatedAttachmentFile {
  id: string;
  previewUrl: string | null;
}

interface AttachmentMenuProps {
  open: boolean;
  disabled: boolean;
  initialCaption?: string;
  recentChatMedia?: MediaAttachment[];
  onOpenChange: (open: boolean) => void;
  /** Desktop direct multi-file selection callback */
  onFiles: (files: File[]) => void;
  /** Mobile sheet batch send callback (uploads & sends queued files + optional caption) */
  onSendMobileBatch: (items: ValidatedAttachmentFile[], caption: string) => Promise<void>;
  /** Optional quick re-attach of an already uploaded media item from the current chat */
  onAttachExistingMedia?: (attachment: MediaAttachment) => void;
}

export function detectMobileAttachmentMode(): boolean {
  if (typeof window === 'undefined') return false;
  const narrow =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 767px)').matches
      : window.innerWidth < 768;
  const coarse =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(pointer: coarse)').matches
      : false;
  return narrow || coarse;
}

function getDocumentIcon(fileName: string) {
  const lower = fileName.toLowerCase();
  if (/\.(xlsx?|csv)$/.test(lower)) return FileSpreadsheet;
  if (/\.(zip|rar|7z|tar|gz)$/.test(lower)) return FileArchive;
  return FileText;
}

export function AttachmentMenu({
  open,
  disabled,
  initialCaption = '',
  recentChatMedia = [],
  onOpenChange,
  onFiles,
  onSendMobileBatch,
  onAttachExistingMedia,
}: AttachmentMenuProps) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const desktopInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const docsInputRef = useRef<HTMLInputElement>(null);

  const [isMobileMode, setIsMobileMode] = useState<boolean>(detectMobileAttachmentMode);
  const [activeTab, setActiveTab] = useState<'media' | 'files'>('media');
  const [queue, setQueue] = useState<MobileQueuedItem[]>([]);
  const [caption, setCaption] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [validating, setValidating] = useState(false);
  const [sending, setSending] = useState(false);

  // Swipe-down dismissal tracking for mobile bottom sheet
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const dragStartYRef = useRef<number | null>(null);

  // Track all allocated Blob URLs so every single one is guaranteed to be revoked
  const allocatedUrlsRef = useRef<Set<string>>(new Set());

  const revokeUrl = useCallback((url: string | null) => {
    if (!url) return;
    if (allocatedUrlsRef.current.has(url)) {
      URL.revokeObjectURL(url);
      allocatedUrlsRef.current.delete(url);
    }
  }, []);

  const revokeAllUrls = useCallback(() => {
    for (const url of allocatedUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    allocatedUrlsRef.current.clear();
  }, []);

  const closeSheet = useCallback(() => {
    revokeAllUrls();
    setQueue([]);
    setErrors([]);
    setCaption('');
    setDragOffsetY(0);
    dragStartYRef.current = null;
    onOpenChange(false);
    triggerRef.current?.focus();
  }, [onOpenChange, revokeAllUrls]);

  // Listen to viewport / pointer capability changes
  useEffect(() => {
    const update = () => setIsMobileMode(detectMobileAttachmentMode());
    const mqNarrow = window.matchMedia?.('(max-width: 767px)');
    const mqCoarse = window.matchMedia?.('(pointer: coarse)');
    mqNarrow?.addEventListener?.('change', update);
    mqCoarse?.addEventListener?.('change', update);
    window.addEventListener('resize', update);
    return () => {
      mqNarrow?.removeEventListener?.('change', update);
      mqCoarse?.removeEventListener?.('change', update);
      window.removeEventListener('resize', update);
    };
  }, []);

  // Seed caption from current draft when opening mobile sheet; revoke URLs when closed externally
  useEffect(() => {
    if (open) {
      setCaption(initialCaption);
      setErrors([]);
      setDragOffsetY(0);
    } else {
      revokeAllUrls();
      setQueue([]);
      setErrors([]);
      setDragOffsetY(0);
    }
  }, [open, initialCaption, revokeAllUrls]);

  // Ensure zero leaks on unmount
  useEffect(() => revokeAllUrls, [revokeAllUrls]);

  // Close sheet on Escape key
  useEffect(() => {
    if (!open || !isMobileMode) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeSheet();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, isMobileMode, closeSheet]);

  const enqueueMobileFiles = useCallback(
    async (fileList: FileList | File[] | null, preferredTab?: 'media' | 'files') => {
      if (!fileList || fileList.length === 0) return;
      const files = Array.from(fileList);
      setValidating(true);

      const added: MobileQueuedItem[] = [];
      const nextErrors: string[] = [];

      for (const file of files) {
        try {
          const validated = await validateAttachmentFile(file);
          let previewUrl: string | null = null;
          if (validated.kind === 'image') {
            previewUrl = URL.createObjectURL(file);
            allocatedUrlsRef.current.add(previewUrl);
          } else if (validated.kind === 'video' && !validated.thumbnailDataUrl) {
            previewUrl = URL.createObjectURL(file);
            allocatedUrlsRef.current.add(previewUrl);
          }
          added.push({
            ...validated,
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            previewUrl,
          });
        } catch (err) {
          nextErrors.push(err instanceof Error ? err.message : `Не удалось обработать файл «${file.name}».`);
        }
      }

      if (added.length > 0) {
        setQueue((prev) => [...prev, ...added]);
        if (preferredTab) {
          setActiveTab(preferredTab);
        } else {
          const hasMedia = added.some((i) => i.kind === 'image' || i.kind === 'video');
          const hasDocs = added.some((i) => i.kind === 'document');
          if (hasDocs && !hasMedia) setActiveTab('files');
          else if (hasMedia && !hasDocs) setActiveTab('media');
        }
      }

      if (nextErrors.length > 0) {
        setErrors(nextErrors);
      }
      setValidating(false);
    },
    []
  );

  const removeQueueItem = useCallback(
    (id: string) => {
      setQueue((prev) => {
        const target = prev.find((item) => item.id === id);
        if (target?.previewUrl) revokeUrl(target.previewUrl);
        return prev.filter((item) => item.id !== id);
      });
    },
    [revokeUrl]
  );

  const handleSendMobile = async () => {
    if (queue.length === 0 || sending || validating) return;
    setSending(true);
    setErrors([]);
    try {
      await onSendMobileBatch(
        queue.map(({ file, kind, durationSeconds, thumbnailDataUrl }) => ({
          file,
          kind,
          durationSeconds,
          thumbnailDataUrl,
        })),
        caption
      );
      closeSheet();
    } catch (err) {
      setErrors([err instanceof Error ? err.message : 'Не удалось отправить вложения.']);
    } finally {
      setSending(false);
    }
  };

  const mediaItems = useMemo(
    () => queue.filter((item) => item.kind === 'image' || item.kind === 'video'),
    [queue]
  );
  const documentItems = useMemo(() => queue.filter((item) => item.kind === 'document'), [queue]);

  const recentVisualMedia = useMemo(
    () =>
      recentChatMedia
        .filter((m) => m.kind === 'image' || m.kind === 'video')
        .slice(-8)
        .reverse(),
    [recentChatMedia]
  );

  const handleTriggerClick = () => {
    if (disabled) return;
    // Always re-check live viewport/pointer at click time so resizing works seamlessly
    const mobileNow = detectMobileAttachmentMode();
    setIsMobileMode(mobileNow);
    if (!mobileNow) {
      // Desktop: immediately open native OS file explorer accepting all supported files
      onOpenChange(false);
      desktopInputRef.current?.click();
      return;
    }
    // Mobile: toggle Swiss Terminal bottom sheet
    if (open) closeSheet();
    else onOpenChange(true);
  };

  const onHandlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    dragStartYRef.current = e.clientY;
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const onHandlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartYRef.current === null) return;
    const delta = Math.max(0, e.clientY - dragStartYRef.current);
    setDragOffsetY(delta);
  };

  const onHandlePointerEnd = () => {
    if (dragStartYRef.current === null) return;
    const shouldClose = dragOffsetY > 72;
    dragStartYRef.current = null;
    if (shouldClose) {
      closeSheet();
    } else {
      setDragOffsetY(0);
    }
  };

  const renderMediaThumb = (item: MobileQueuedItem) => {
    if (item.kind === 'image' && item.previewUrl) {
      return <img src={item.previewUrl} alt={item.file.name} className="nx-sheet-thumb-media" />;
    }
    if (item.kind === 'video') {
      if (item.thumbnailDataUrl) {
        return <img src={item.thumbnailDataUrl} alt={item.file.name} className="nx-sheet-thumb-media" />;
      }
      if (item.previewUrl) {
        return <video src={item.previewUrl} muted playsInline preload="metadata" className="nx-sheet-thumb-media" />;
      }
      return (
        <div className="nx-sheet-thumb-fallback">
          <Film size={22} />
        </div>
      );
    }
    return (
      <div className="nx-sheet-thumb-fallback">
        <ImageIcon size={22} />
      </div>
    );
  };

  const isSheetOpen = open && isMobileMode;

  return (
    <div className="nx-attach-menu">
      {/* Single universal attachment button */}
      <button
        ref={triggerRef}
        type="button"
        className={`nx-btn nx-btn-ghost nx-btn-icon nx-attach-trigger ${isSheetOpen ? 'active' : ''}`}
        aria-label="Прикрепить файл"
        title="Прикрепить файл"
        aria-haspopup={isMobileMode ? 'dialog' : undefined}
        aria-expanded={isMobileMode ? isSheetOpen : undefined}
        disabled={disabled}
        onClick={handleTriggerClick}
      >
        <Paperclip size={17} aria-hidden />
      </button>

      {/* Desktop universal file input (all supported types, multiple) */}
      <input
        ref={desktopInputRef}
        type="file"
        accept={ALL_SUPPORTED_FILE_ACCEPT}
        multiple
        hidden
        data-testid="desktop-file-input"
        onChange={(event) => {
          const picked = event.currentTarget.files ? Array.from(event.currentTarget.files) : [];
          event.currentTarget.value = '';
          if (picked.length > 0) onFiles(picked);
        }}
      />

      {/* Mobile native inputs */}
      <input
        ref={galleryInputRef}
        type="file"
        accept={MEDIA_ACCEPT}
        multiple
        hidden
        data-testid="mobile-gallery-input"
        onChange={(event) => {
          const files = event.currentTarget.files ? Array.from(event.currentTarget.files) : [];
          event.currentTarget.value = '';
          void enqueueMobileFiles(files, 'media');
        }}
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept={MEDIA_ACCEPT}
        capture="environment"
        hidden
        data-testid="mobile-camera-input"
        onChange={(event) => {
          const files = event.currentTarget.files ? Array.from(event.currentTarget.files) : [];
          event.currentTarget.value = '';
          void enqueueMobileFiles(files, 'media');
        }}
      />
      <input
        ref={docsInputRef}
        type="file"
        multiple
        hidden
        data-testid="mobile-docs-input"
        onChange={(event) => {
          const files = event.currentTarget.files ? Array.from(event.currentTarget.files) : [];
          event.currentTarget.value = '';
          void enqueueMobileFiles(files, 'files');
        }}
      />

      {/* Mobile Bottom Sheet (Swiss Terminal) rendered in a body portal to escape ancestor transforms */}
      {isSheetOpen &&
        createPortal(
          <div
            className="nx-sheet-backdrop"
            data-pop-root="true"
            data-testid="mobile-attachment-backdrop"
            onClick={(e) => {
              if (e.target === e.currentTarget) closeSheet();
            }}
          >
          <div
            className="nx-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Прикрепить вложение"
            data-testid="mobile-attachment-sheet"
            style={{
              transform: dragOffsetY > 0 ? `translateY(${dragOffsetY}px)` : undefined,
              transition: dragStartYRef.current !== null ? 'none' : undefined,
            }}
          >
            {/* Swipe handle */}
            <div
              className="nx-sheet-handle-zone"
              onPointerDown={onHandlePointerDown}
              onPointerMove={onHandlePointerMove}
              onPointerUp={onHandlePointerEnd}
              onPointerCancel={onHandlePointerEnd}
            >
              <div className="nx-sheet-handle" />
            </div>

            {/* Header with Telegram-style tabs: Медиа | Файлы */}
            <div className="nx-sheet-header">
              <div className="nx-sheet-tabs" role="tablist" aria-label="Тип вложения">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'media'}
                  className={`nx-sheet-tab ${activeTab === 'media' ? 'active' : ''}`}
                  onClick={() => setActiveTab('media')}
                >
                  <span>Медиа</span>
                  {mediaItems.length > 0 && <span className="nx-sheet-tab-count mono">{mediaItems.length}</span>}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'files'}
                  className={`nx-sheet-tab ${activeTab === 'files' ? 'active' : ''}`}
                  onClick={() => setActiveTab('files')}
                >
                  <span>Файлы</span>
                  {documentItems.length > 0 && <span className="nx-sheet-tab-count mono">{documentItems.length}</span>}
                </button>
              </div>
              <button
                type="button"
                className="nx-btn nx-btn-ghost nx-btn-icon"
                aria-label="Закрыть панель вложений"
                onClick={closeSheet}
              >
                <X size={17} />
              </button>
            </div>

            {/* Validation errors (non-blocking for valid items) */}
            {errors.length > 0 && (
              <div className="nx-sheet-errors" role="alert">
                <div className="nx-alert nx-alert-red" style={{ alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                    <AlertCircle size={15} style={{ flex: 'none', marginTop: 2 }} />
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                      {errors.map((msg, i) => (
                        <span key={i}>{msg}</span>
                      ))}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="nx-btn nx-btn-ghost nx-btn-icon"
                    style={{ width: 24, height: 24, color: 'inherit' }}
                    aria-label="Скрыть ошибку"
                    onClick={() => setErrors([])}
                  >
                    <X size={13} />
                  </button>
                </div>
              </div>
            )}

            {/* Sheet body */}
            <div className="nx-sheet-body">
              {activeTab === 'media' ? (
                <>
                  <div className="nx-sheet-media-actions">
                    <button
                      type="button"
                      className="nx-sheet-action-btn"
                      disabled={validating || sending}
                      onClick={() => galleryInputRef.current?.click()}
                    >
                      <ImageIcon size={20} />
                      <span>Выбрать из галереи</span>
                    </button>
                    <button
                      type="button"
                      className="nx-sheet-action-btn"
                      disabled={validating || sending}
                      onClick={() => cameraInputRef.current?.click()}
                    >
                      <Camera size={20} />
                      <span>Снять на камеру</span>
                    </button>
                  </div>

                  <div className="nx-sheet-limit-note mono">
                    Фото и видео до 20 сек · макс. 25 МБ на файл
                  </div>

                  {/* Selected media preview grid */}
                  {mediaItems.length > 0 && (
                    <div className="nx-sheet-section">
                      <div className="nx-section-label">Выбрано для отправки ({mediaItems.length})</div>
                      <div className="nx-sheet-media-grid">
                        {mediaItems.map((item) => (
                          <div key={item.id} className="nx-sheet-media-tile">
                            {renderMediaThumb(item)}
                            {item.kind === 'video' && (
                              <span className="nx-sheet-video-badge mono">
                                <Film size={10} />
                                {formatDurationShort(item.durationSeconds)}
                              </span>
                            )}
                            <button
                              type="button"
                              className="nx-sheet-tile-remove"
                              aria-label={`Удалить ${item.file.name}`}
                              onClick={() => removeQueueItem(item.id)}
                            >
                              <X size={12} />
                            </button>
                          </div>
                        ))}
                        <button
                          type="button"
                          className="nx-sheet-media-add"
                          aria-label="Добавить ещё медиа"
                          disabled={validating || sending}
                          onClick={() => galleryInputRef.current?.click()}
                        >
                          <Plus size={18} />
                          <span>Ещё</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Recent media from current chat */}
                  {recentVisualMedia.length > 0 && (
                    <div className="nx-sheet-section">
                      <div className="nx-section-label">Недавние в этом чате</div>
                      <div className="nx-sheet-recent-strip">
                        {recentVisualMedia.map((media) => {
                          const canReuse =
                            Boolean(onAttachExistingMedia) &&
                            !media.url.startsWith('data:image/svg+xml') &&
                            media.id !== 'att_seed_1';
                          return (
                            <button
                              key={media.id}
                              type="button"
                              className="nx-sheet-recent-tile"
                              disabled={!canReuse}
                              title={canReuse ? `Прикрепить повторно: ${media.fileName}` : media.fileName}
                              onClick={() => {
                                if (!canReuse || !onAttachExistingMedia) return;
                                onAttachExistingMedia(media);
                                closeSheet();
                              }}
                            >
                              {media.kind === 'video' ? (
                                media.thumbnailUrl ? (
                                  <img src={media.thumbnailUrl} alt={media.fileName} className="nx-sheet-thumb-media" />
                                ) : (
                                  <div className="nx-sheet-thumb-fallback">
                                    <Film size={18} />
                                  </div>
                                )
                              ) : (
                                <img src={resolveAssetUrl(media.url)} alt={media.fileName} className="nx-sheet-thumb-media" />
                              )}
                              {media.kind === 'video' && (
                                <span className="nx-sheet-video-badge mono">
                                  {formatDurationShort(media.durationSeconds)}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="nx-sheet-action-btn nx-sheet-action-wide"
                    disabled={validating || sending}
                    onClick={() => docsInputRef.current?.click()}
                  >
                    <FolderOpen size={20} />
                    <span>Выбрать документы</span>
                  </button>

                  <div className="nx-sheet-limit-note mono">
                    PDF, DOCX, XLSX, CSV, TXT, ZIP и другие файлы · до 25 МБ
                  </div>

                  {documentItems.length > 0 ? (
                    <div className="nx-sheet-section">
                      <div className="nx-section-label">Выбранные файлы ({documentItems.length})</div>
                      <div className="nx-sheet-doc-list">
                        {documentItems.map((item) => {
                          const Icon = getDocumentIcon(item.file.name);
                          return (
                            <div key={item.id} className="nx-sheet-doc-row">
                              <div className="nx-sheet-doc-icon">
                                <Icon size={17} />
                              </div>
                              <div className="nx-sheet-doc-meta">
                                <div className="nx-sheet-doc-name">{item.file.name}</div>
                                <div className="nx-sheet-doc-size mono">{formatFileSize(item.file.size)}</div>
                              </div>
                              <button
                                type="button"
                                className="nx-btn nx-btn-ghost nx-btn-icon"
                                aria-label={`Удалить ${item.file.name}`}
                                onClick={() => removeQueueItem(item.id)}
                              >
                                <X size={15} />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <div className="nx-sheet-empty">
                      Файлы не выбраны. Нажмите «Выбрать документы», чтобы открыть файловый менеджер устройства.
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Footer with caption & Send button when files are queued */}
            {queue.length > 0 && (
              <div className="nx-sheet-footer">
                <input
                  type="text"
                  className="nx-input nx-sheet-caption"
                  placeholder="Добавить подпись..."
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleSendMobile();
                    }
                  }}
                />
                <button
                  type="button"
                  className="nx-btn nx-btn-primary nx-sheet-send"
                  disabled={validating || sending}
                  onClick={() => void handleSendMobile()}
                >
                  <Send size={14} />
                  <span>{sending ? 'Отправка...' : `Отправить (${queue.length})`}</span>
                </button>
              </div>
            )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}

export type { AttachmentFileKind, ValidatedAttachmentFile };
