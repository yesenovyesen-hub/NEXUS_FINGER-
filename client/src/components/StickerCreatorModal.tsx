import React, { useEffect, useRef, useState } from 'react';
import { Film, Image as ImageIcon, Scissors, Sparkles, X } from 'lucide-react';
import { resolveAssetUrl } from '../api/client';
import type { MediaAttachment, StickerPack } from '../types';

interface StickerCreatorModalProps {
  packs: StickerPack[];
  currentUserId: string;
  conversationMedia: MediaAttachment[];
  onSubmit: (params: {
    file: Blob;
    fileName: string;
    name: string;
    packId?: string;
    isAnimated: boolean;
    durationSeconds?: number;
    addToFavorites: boolean;
  }) => Promise<void>;
  onClose: () => void;
}

const MAX_ANIM_STICKER_SEC = 3.0;

export const StickerCreatorModal: React.FC<StickerCreatorModalProps> = ({
  packs,
  currentUserId,
  conversationMedia,
  onSubmit,
  onClose,
}) => {
  const [tab, setTab] = useState<'image' | 'animated'>('image');
  const [name, setName] = useState('Мой стикер');
  const customPacks = packs.filter((p) => p.userId === currentUserId && p.source !== 'builtin');
  const [packId, setPackId] = useState(customPacks[0]?.id || '');
  const [addToFavorites, setAddToFavorites] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Image editor state
  const [imageSrc, setImageSrc] = useState<string>('');
  const [zoom, setZoom] = useState(1);
  const [offsetX, setOffsetX] = useState(0);
  const [offsetY, setOffsetY] = useState(0);
  const [removeBg, setRemoveBg] = useState(false);
  const [bgTolerance, setBgTolerance] = useState(34);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Animated sticker state
  const [videoSrc, setVideoSrc] = useState<string>('');
  const [videoDuration, setVideoDuration] = useState(0);
  const [clipStart, setClipStart] = useState(0);
  const [clipLen, setClipLen] = useState(2.5);
  const videoRef = useRef<HTMLVideoElement>(null);

  const convImages = conversationMedia.filter((m) => m.kind === 'image');
  const convVideos = conversationMedia.filter((m) => m.kind === 'video');

  // Render live 512x512 image sticker preview with crop, scale, and optional background removal
  useEffect(() => {
    if (tab !== 'image' || !imageSrc || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      ctx.clearRect(0, 0, 512, 512);
      const baseScale = Math.max(512 / img.width, 512 / img.height) * zoom;
      const drawW = img.width * baseScale;
      const drawH = img.height * baseScale;
      const dx = (512 - drawW) / 2 + offsetX * 2;
      const dy = (512 - drawH) / 2 + offsetY * 2;
      ctx.drawImage(img, dx, dy, drawW, drawH);

      if (removeBg) {
        try {
          const imgData = ctx.getImageData(0, 0, 512, 512);
          const d = imgData.data;
          // Sample corner color (top-left pixel) and key out pixels within tolerance
          const r0 = d[0];
          const g0 = d[1];
          const b0 = d[2];
          const tolSq = bgTolerance * bgTolerance * 3;
          for (let i = 0; i < d.length; i += 4) {
            const dr = d[i] - r0;
            const dg = d[i + 1] - g0;
            const db = d[i + 2] - b0;
            if (dr * dr + dg * dg + db * db <= tolSq) {
              d[i + 3] = 0;
            }
          }
          ctx.putImageData(imgData, 0, 0);
        } catch {
          // cross-origin fallback ignored
        }
      }
    };
    img.src = imageSrc;
  }, [tab, imageSrc, zoom, offsetX, offsetY, removeBg, bgTolerance]);

  const handleImageFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setError('');
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setImageSrc(reader.result);
    };
    reader.readAsDataURL(f);
  };

  const handleVideoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setError('');
    const url = URL.createObjectURL(f);
    setVideoSrc(url);
    setClipStart(0);
  };

  const saveImageSticker = async () => {
    if (!canvasRef.current || !imageSrc) {
      setError('Сначала выберите изображение или фото из диалога.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const blob = await new Promise<Blob | null>((resolve) => {
        canvasRef.current!.toBlob((b) => {
          if (b && b.type === 'image/webp') resolve(b);
          else canvasRef.current!.toBlob(resolve, 'image/png');
        }, 'image/webp', 0.9);
      });
      if (!blob) throw new Error('Не удалось сформировать файл стикера.');
      const ext = blob.type === 'image/webp' ? 'webp' : 'png';
      await onSubmit({
        file: blob,
        fileName: `${name.trim() || 'sticker'}.${ext}`,
        name: name.trim() || 'Мой стикер',
        packId: packId || undefined,
        isAnimated: false,
        addToFavorites,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка сохранения стикера.');
    } finally {
      setBusy(false);
    }
  };

  const saveAnimatedSticker = async () => {
    const video = videoRef.current;
    if (!video || !videoSrc) {
      setError('Сначала загрузите видео или выберите ролик из диалога.');
      return;
    }
    if (clipLen > MAX_ANIM_STICKER_SEC || clipLen < 0.5) {
      setError(`Длительность анимированного стикера должна быть от 0.5 до ${MAX_ANIM_STICKER_SEC} секунд.`);
      return;
    }
    if (typeof MediaRecorder === 'undefined') {
      setError('Ваш браузер не поддерживает MediaRecorder для конвертации анимированных стикеров.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      const offscreen = document.createElement('canvas');
      offscreen.width = 512;
      offscreen.height = 512;
      const ctx = offscreen.getContext('2d')!;
      const stream = offscreen.captureStream(15);
      const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp8') ? 'video/webm;codecs=vp8' : 'video/webm';
      const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 420_000 });
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };

      const donePromise = new Promise<Blob>((resolve) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: 'video/webm' }));
      });

      video.muted = true;
      video.currentTime = clipStart;
      await new Promise<void>((res) => {
        const handler = () => {
          video.removeEventListener('seeked', handler);
          res();
        };
        video.addEventListener('seeked', handler);
      });

      recorder.start();
      await video.play();
      const startTs = performance.now();
      const targetMs = clipLen * 1000;

      const drawLoop = () => {
        const vw = video.videoWidth || 512;
        const vh = video.videoHeight || 512;
        const scale = Math.max(512 / vw, 512 / vh);
        const dw = vw * scale;
        const dh = vh * scale;
        ctx.clearRect(0, 0, 512, 512);
        ctx.drawImage(video, (512 - dw) / 2, (512 - dh) / 2, dw, dh);
        if (performance.now() - startTs < targetMs && !video.ended) {
          requestAnimationFrame(drawLoop);
        } else {
          video.pause();
          recorder.stop();
        }
      };
      requestAnimationFrame(drawLoop);

      const webmBlob = await donePromise;
      if (webmBlob.size > 550 * 1024) {
        throw new Error(`Стикер получился слишком большим (${Math.round(webmBlob.size / 1024)} КБ). Сократите фрагмент до 1.5–2 сек.`);
      }

      await onSubmit({
        file: webmBlob,
        fileName: `${name.trim() || 'animated-sticker'}.webm`,
        name: name.trim() || 'Анимированный стикер',
        packId: packId || undefined,
        isAnimated: true,
        durationSeconds: Number(clipLen.toFixed(2)),
        addToFavorites,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка создания анимированного стикера.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="nx-modal-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="nx-modal nx-modal-wide" role="dialog" aria-modal="true" aria-label="Создать стикер">
        <div className="nx-modal-header">
          <h3 className="nx-modal-title">Создать стикер</h3>
          <button type="button" className="nx-btn nx-btn-ghost nx-btn-icon" onClick={onClose} aria-label="Закрыть">
            <X size={16} />
          </button>
        </div>

        <div className="nx-ws-nav">
          <button type="button" className={`nx-ws-nav-btn ${tab === 'image' ? 'active' : ''}`} onClick={() => setTab('image')}>
            <ImageIcon size={14} />
            <span>Стикер из фото (512×512)</span>
          </button>
          <button type="button" className={`nx-ws-nav-btn ${tab === 'animated' ? 'active' : ''}`} onClick={() => setTab('animated')}>
            <Film size={14} />
            <span>Анимированный (до 3 сек)</span>
          </button>
        </div>

        {error && <div className="nx-alert nx-alert-red">{error}</div>}

        {tab === 'image' ? (
          <div style={{ display: 'grid', gridTemplateColumns: '220px 1fr', gap: 16, alignItems: 'start' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div
                className="nx-checkerboard"
                style={{
                  width: 220,
                  height: 220,
                  borderRadius: 10,
                  border: '1px solid var(--border-strong)',
                  overflow: 'hidden',
                  display: 'grid',
                  placeItems: 'center',
                }}
              >
                {imageSrc ? (
                  <canvas ref={canvasRef} width={512} height={512} style={{ width: '100%', height: '100%' }} />
                ) : (
                  <span style={{ fontSize: 12, color: 'var(--ink-muted)', textAlign: 'center', padding: 12 }}>
                    Предпросмотр стикера (прозрачный фон)
                  </span>
                )}
              </div>
              <label className="nx-btn nx-btn-sm" style={{ cursor: 'pointer' }}>
                <ImageIcon size={13} />
                <span>Загрузить изображение</span>
                <input type="file" accept="image/*" hidden onChange={handleImageFile} />
              </label>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {convImages.length > 0 && (
                <div className="nx-field">
                  <label>Или выберите фото из текущего диалога</label>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {convImages.slice(0, 6).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setImageSrc(resolveAssetUrl(m.url))}
                        style={{
                          width: 44,
                          height: 44,
                          borderRadius: 6,
                          overflow: 'hidden',
                          border: '1px solid var(--border-strong)',
                        }}
                        title={m.fileName}
                      >
                        <img src={resolveAssetUrl(m.url)} alt={m.fileName} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="nx-field">
                <label>Масштаб: {zoom.toFixed(2)}×</label>
                <input type="range" min={0.6} max={2.5} step={0.05} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div className="nx-field">
                  <label>Кадрирование X ({offsetX})</label>
                  <input type="range" min={-120} max={120} value={offsetX} onChange={(e) => setOffsetX(Number(e.target.value))} />
                </div>
                <div className="nx-field">
                  <label>Кадрирование Y ({offsetY})</label>
                  <input type="range" min={-120} max={120} value={offsetY} onChange={(e) => setOffsetY(Number(e.target.value))} />
                </div>
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
                <input type="checkbox" checked={removeBg} onChange={(e) => setRemoveBg(e.target.checked)} />
                <Sparkles size={14} />
                <span>Удалить однотонный фон (альфа-канал)</span>
              </label>

              {removeBg && (
                <div className="nx-field">
                  <label>Чувствительность удаления фона: {bgTolerance}</label>
                  <input type="range" min={8} max={90} value={bgTolerance} onChange={(e) => setBgTolerance(Number(e.target.value))} />
                </div>
              )}
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="nx-alert nx-alert-amber">
              <Scissors size={15} style={{ flex: 'none', marginTop: 2 }} />
              <span>
                Анимированные стикеры отличаются от обычных видеовложений (до 20 сек): они должны быть короткими (до{' '}
                <b>3.0 сек</b>), квадратными (512×512) и весить не более <b>550 КБ</b>.
              </span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '220px 1fr', gap: 16 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div
                  style={{
                    width: 220,
                    height: 220,
                    borderRadius: 10,
                    background: '#0a0b0d',
                    border: '1px solid var(--border-strong)',
                    overflow: 'hidden',
                    display: 'grid',
                    placeItems: 'center',
                  }}
                >
                  {videoSrc ? (
                    <video
                      ref={videoRef}
                      src={videoSrc}
                      controls
                      muted
                      playsInline
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                      onLoadedMetadata={(e) => {
                        const d = e.currentTarget.duration;
                        if (Number.isFinite(d)) {
                          setVideoDuration(d);
                          setClipLen(Math.min(MAX_ANIM_STICKER_SEC, Math.max(0.5, Number(d.toFixed(1)))));
                        }
                      }}
                    />
                  ) : (
                    <span style={{ fontSize: 12, color: '#9ca3af', textAlign: 'center', padding: 12 }}>
                      Загрузите видео для вырезки стикера
                    </span>
                  )}
                </div>
                <label className="nx-btn nx-btn-sm" style={{ cursor: 'pointer' }}>
                  <Film size={13} />
                  <span>Загрузить видео</span>
                  <input type="file" accept="video/mp4,video/webm,video/quicktime" hidden onChange={handleVideoFile} />
                </label>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {convVideos.length > 0 && (
                  <div className="nx-field">
                    <label>Видео из текущего диалога</label>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {convVideos.map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          className="nx-btn nx-btn-sm"
                          onClick={() => setVideoSrc(resolveAssetUrl(v.url))}
                        >
                          <Film size={12} />
                          <span>{v.fileName.slice(0, 16)}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="nx-field">
                  <label>Начало фрагмента: {clipStart.toFixed(1)} сек</label>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0, videoDuration - 0.5)}
                    step={0.1}
                    value={clipStart}
                    onChange={(e) => {
                      const next = Number(e.target.value);
                      setClipStart(next);
                      if (videoRef.current) videoRef.current.currentTime = next;
                    }}
                  />
                </div>

                <div className="nx-field">
                  <label>Длительность клипа (макс. 3.0 сек): {clipLen.toFixed(1)} сек</label>
                  <input
                    type="range"
                    min={0.5}
                    max={MAX_ANIM_STICKER_SEC}
                    step={0.1}
                    value={clipLen}
                    onChange={(e) => setClipLen(Number(e.target.value))}
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <div className="nx-field">
            <label>Название стикера</label>
            <input className="nx-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} />
          </div>
          <div className="nx-field">
            <label>Набор стикеров</label>
            <select className="nx-input" value={packId} onChange={(e) => setPackId(e.target.value)}>
              <option value="">Мои стикеры (авто)</option>
              {customPacks.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
          <input type="checkbox" checked={addToFavorites} onChange={(e) => setAddToFavorites(e.target.checked)} />
          <span>Сразу добавить в «Избранные»</span>
        </label>

        <div className="nx-modal-footer">
          <button type="button" className="nx-btn" onClick={onClose} disabled={busy}>
            Отмена
          </button>
          <button
            type="button"
            className="nx-btn nx-btn-primary"
            disabled={busy}
            onClick={tab === 'image' ? saveImageSticker : saveAnimatedSticker}
          >
            {busy ? 'Сохранение...' : 'Сохранить стикер'}
          </button>
        </div>
      </div>
    </div>
  );
};
