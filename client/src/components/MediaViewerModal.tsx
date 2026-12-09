import React, { useEffect } from 'react';
import { Download, FileText, X } from 'lucide-react';
import { resolveAssetUrl, resolveDownloadUrl } from '../api/client';
import type { MediaAttachment } from '../types';
import { isCircleAttachment } from '../utils/circleMedia';
import { VideoNotePlayer } from './VideoNotePlayer';

interface MediaViewerModalProps {
  media: MediaAttachment;
  onClose: () => void;
}

export const MediaViewerModal: React.FC<MediaViewerModalProps> = ({ media, onClose }) => {
  const isCircle = isCircleAttachment(media);
  const isImage = !isCircle && media.kind === 'image';
  const isVideo = !isCircle && media.kind === 'video';
  const assetUrl = resolveAssetUrl(media.url);
  const downloadUrl = resolveDownloadUrl(media.url);
  const sizeKb = Math.max(1, Math.round((media.sizeBytes || 0) / 1024));

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      className="nx-media-viewer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={isCircle ? 'Просмотр видеокружка' : `Просмотр: ${media.fileName}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="nx-media-viewer-bar">
        <div className="nx-media-viewer-meta">
          <strong className="nx-media-viewer-title">
            {isCircle ? 'Видеокружок' : media.fileName}
          </strong>
          {media.sizeBytes > 0 && <span className="mono nx-media-viewer-size">{sizeKb} КБ</span>}
        </div>
        <div className="nx-media-viewer-actions">
          {!isCircle && !media.url.startsWith('data:') && (
            <a
              href={downloadUrl}
              download={media.fileName}
              className="nx-btn nx-btn-ghost nx-btn-sm"
              style={{ textDecoration: 'none', color: '#f3f4f2' }}
            >
              <Download size={14} />
              <span>Скачать</span>
            </a>
          )}
          <button
            type="button"
            className="nx-btn nx-btn-ghost nx-btn-icon"
            style={{ color: '#f3f4f2' }}
            onClick={onClose}
            aria-label="Закрыть просмотр"
          >
            <X size={18} />
          </button>
        </div>
      </div>

      <div className="nx-media-viewer-stage" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        {isCircle ? (
          <VideoNotePlayer
            url={media.url}
            durationSeconds={Math.max(1, Math.round(media.durationSeconds || 5))}
          />
        ) : isImage ? (
          <img src={assetUrl} alt={media.fileName} className="nx-media-viewer-img" />
        ) : isVideo ? (
          <video
            src={assetUrl}
            controls
            autoPlay
            playsInline
            controlsList="nodownload"
            className="nx-media-viewer-video"
          />
        ) : (
          <div className="nx-media-viewer-doc">
            <FileText size={34} />
            <div className="nx-media-viewer-doc-name">{media.fileName}</div>
            <div className="mono nx-media-viewer-size">{sizeKb} КБ</div>
            <a
              href={downloadUrl}
              download={media.fileName}
              className="nx-btn nx-btn-primary"
              style={{ textDecoration: 'none' }}
            >
              <Download size={15} />
              <span>Скачать файл</span>
            </a>
          </div>
        )}
      </div>
    </div>
  );
};
