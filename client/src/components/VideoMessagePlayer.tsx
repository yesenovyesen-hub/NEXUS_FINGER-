import React, { useRef, useState } from 'react';
import { Download, Maximize2, Pause, Play, RotateCcw, RotateCw, Volume2, VolumeX } from 'lucide-react';
import { resolveAssetUrl } from '../api/client';

interface VideoMessagePlayerProps {
  src: string;
  fileName: string;
  initialDuration?: number | null;
}

function formatSec(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const s = Math.floor(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export const VideoMessagePlayer: React.FC<VideoMessagePlayerProps> = ({ src, fileName, initialDuration }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(initialDuration || 0);

  const resolvedSrc = resolveAssetUrl(src);
  const downloadHref = resolvedSrc.includes('?') ? `${resolvedSrc}&download=1` : `${resolvedSrc}?download=1`;

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      void v.play().catch(() => {});
    } else {
      v.pause();
    }
  };

  const seekBy = (delta: number) => {
    const v = videoRef.current;
    if (!v) return;
    const max = v.duration || duration || 20;
    v.currentTime = Math.max(0, Math.min(max, v.currentTime + delta));
    setCurrentTime(v.currentTime);
  };

  const onSeekChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = videoRef.current;
    const next = Number(e.target.value);
    if (v) v.currentTime = next;
    setCurrentTime(next);
  };

  const toggleMute = () => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = !v.muted;
    setMuted(v.muted);
  };

  const openFullscreen = () => {
    const v = videoRef.current;
    if (v?.requestFullscreen) {
      void v.requestFullscreen().catch(() => {});
    }
  };

  return (
    <div className="nx-video-card">
      <video
        ref={videoRef}
        className="nx-video-el"
        src={resolvedSrc}
        preload="metadata"
        playsInline
        onClick={togglePlay}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
      />

      <div className="nx-video-controls">
        <div className="nx-video-bar-row">
          <input
            type="range"
            className="nx-video-seek"
            aria-label="Перемотка видео"
            min={0}
            max={Math.max(0.1, duration || 1)}
            step={0.1}
            value={Math.min(currentTime, duration || 1)}
            onChange={onSeekChange}
          />
          <span className="mono" style={{ fontSize: 11, color: '#cbd5e1', flex: 'none' }}>
            {formatSec(currentTime)} / {formatSec(duration)}
          </span>
        </div>

        <div className="nx-video-btn-row">
          <div className="nx-video-btn-group">
            <button type="button" className="nx-video-ctrl-btn" onClick={togglePlay} aria-label={playing ? 'Пауза' : 'Воспроизвести'}>
              {playing ? <Pause size={13} /> : <Play size={13} />}
              <span>{playing ? 'Пауза' : 'Старт'}</span>
            </button>
            <button type="button" className="nx-video-ctrl-btn" onClick={() => seekBy(-5)} title="Назад на 5 сек" aria-label="Назад 5 секунд">
              <RotateCcw size={12} />
              <span>-5с</span>
            </button>
            <button type="button" className="nx-video-ctrl-btn" onClick={() => seekBy(5)} title="Вперёд на 5 сек" aria-label="Вперёд 5 секунд">
              <RotateCw size={12} />
              <span>+5с</span>
            </button>
          </div>

          <div className="nx-video-btn-group">
            <button type="button" className="nx-video-ctrl-btn" onClick={toggleMute} aria-label={muted ? 'Включить звук' : 'Выключить звук'}>
              {muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
            </button>
            <button type="button" className="nx-video-ctrl-btn" onClick={openFullscreen} aria-label="Полный экран">
              <Maximize2 size={12} />
            </button>
            <a
              href={downloadHref}
              download={fileName}
              className="nx-video-ctrl-btn"
              title={`Скачать ${fileName}`}
              aria-label={`Скачать ${fileName}`}
              style={{ textDecoration: 'none' }}
            >
              <Download size={12} />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};
