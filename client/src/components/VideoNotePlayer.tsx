import React, { useEffect, useId, useRef, useState } from 'react';
import { AlertCircle, Play, Volume2, VolumeX } from 'lucide-react';
import { resolveAssetUrl } from '../api/client';

interface VideoNotePlayerProps {
  url: string;
  durationSeconds: number;
  sending?: boolean;
}

const VNOTE_PLAY_EVENT = 'nexus:vnote-play';

function fmtSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export const VideoNotePlayer: React.FC<VideoNotePlayerProps> = ({ url, durationSeconds, sending = false }) => {
  const instanceId = useId();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [unmutedPlaying, setUnmutedPlaying] = useState(false);
  const [paused, setPaused] = useState(false);
  const [playbackError, setPlaybackError] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(Math.max(1, durationSeconds || 1));

  const src = url.startsWith('blob:') || url.startsWith('data:') ? url : resolveAssetUrl(url);
  const radius = 101;
  const circumference = 2 * Math.PI * radius;
  const progress = unmutedPlaying ? Math.min(1, currentTime / Math.max(0.25, duration)) : 0;
  const dashOffset = circumference * (1 - progress);

  // Enforce inline playback attributes on iOS/Android WebViews so mobile browsers never hijack the circle
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    vid.setAttribute('webkit-playsinline', 'true');
    vid.setAttribute('x-webkit-airplay', 'deny');
    vid.setAttribute('playsinline', 'true');
  }, []);

  // Reset error state if the underlying media URL changes (e.g., optimistic blob -> persisted server URL)
  useEffect(() => {
    setPlaybackError(false);
  }, [src]);

  // Mute and reset this circle when another video circle starts playing with sound
  useEffect(() => {
    const onOtherPlay = (ev: Event) => {
      const detail = (ev as CustomEvent<{ id: string }>).detail;
      if (!detail || detail.id === instanceId) return;
      const vid = videoRef.current;
      if (!vid) return;
      setUnmutedPlaying(false);
      setPaused(false);
      setCurrentTime(0);
      vid.muted = true;
      vid.loop = true;
      void vid.play().catch(() => {});
    };
    window.addEventListener(VNOTE_PLAY_EVENT, onOtherPlay);
    return () => window.removeEventListener(VNOTE_PLAY_EVENT, onOtherPlay);
  }, [instanceId]);

  // Smooth 60fps radial progress ring during active playback
  useEffect(() => {
    if (!unmutedPlaying || paused) return;
    let rafId = 0;
    const tick = () => {
      const vid = videoRef.current;
      if (vid) {
        setCurrentTime(vid.currentTime || 0);
        if (Number.isFinite(vid.duration) && vid.duration > 0) {
          setDuration(vid.duration);
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [unmutedPlaying, paused]);

  const handleTap = () => {
    const vid = videoRef.current;
    if (!vid) return;

    if (playbackError) {
      setPlaybackError(false);
      vid.load();
    }

    if (!unmutedPlaying) {
      window.dispatchEvent(new CustomEvent(VNOTE_PLAY_EVENT, { detail: { id: instanceId } }));
      // Telegram-style: tap circle to expand smoothly & play from 0:00 with sound ON
      vid.muted = false;
      vid.loop = false;
      try {
        if (vid.readyState >= 1) {
          vid.currentTime = 0;
        }
      } catch {
        // iOS Safari can throw if metadata is not yet buffered
      }
      setCurrentTime(0);
      setUnmutedPlaying(true);
      setPaused(false);
      void vid.play().catch(() => {
        vid.muted = true;
        setUnmutedPlaying(false);
      });
      return;
    }

    if (vid.paused) {
      setPaused(false);
      void vid.play().catch(() => {});
    } else {
      vid.pause();
      setPaused(true);
    }
  };

  return (
    <div
      className={`nx-vnote-player ${unmutedPlaying ? 'is-active' : ''} ${paused ? 'is-paused' : ''} ${sending ? 'is-sending' : ''} ${playbackError ? 'is-error' : ''}`}
      data-no-double-reaction
      onClick={handleTap}
      role="button"
      tabIndex={0}
      aria-label={
        playbackError
          ? 'Повторить загрузку видеокружка'
          : unmutedPlaying
            ? paused
              ? 'Продолжить видеокружок'
              : 'Пауза видеокружка'
            : 'Включить звук видеокружка'
      }
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleTap();
        }
      }}
    >
      <svg className="nx-vnote-player-ring" viewBox="0 0 212 212" aria-hidden="true">
        <circle cx="106" cy="106" r={radius} className="nx-vnote-ring-bg" />
        {sending ? (
          <circle
            cx="106"
            cy="106"
            r={radius}
            className="nx-vnote-ring-fg sending"
            strokeDasharray={`${circumference * 0.28} ${circumference * 0.72}`}
          />
        ) : (
          unmutedPlaying && (
            <circle
              cx="106"
              cy="106"
              r={radius}
              className="nx-vnote-ring-fg active"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
            />
          )
        )}
      </svg>

      <div className="nx-vnote-player-circle">
        <video
          ref={videoRef}
          src={src}
          autoPlay
          loop={!unmutedPlaying}
          muted={!unmutedPlaying}
          playsInline
          disablePictureInPicture
          disableRemotePlayback
          controlsList="nodownload nofullscreen noremoteplayback"
          preload="metadata"
          className="nx-vnote-video"
          onLoadedMetadata={(e) => {
            setPlaybackError(false);
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) setDuration(d);
          }}
          onCanPlay={() => setPlaybackError(false)}
          onError={() => {
            setPlaybackError(true);
            setUnmutedPlaying(false);
            setPaused(false);
          }}
          onEnded={() => {
            if (unmutedPlaying && videoRef.current) {
              setUnmutedPlaying(false);
              setPaused(false);
              setCurrentTime(0);
              videoRef.current.muted = true;
              videoRef.current.loop = true;
              void videoRef.current.play().catch(() => {});
            }
          }}
        />

        {playbackError ? (
          <div className="nx-vnote-error-overlay">
            <AlertCircle size={22} />
            <span>Нажмите для повтора</span>
          </div>
        ) : (
          <div className={`nx-vnote-center-icon ${paused ? 'visible' : ''}`} aria-hidden={!paused}>
            <Play size={26} />
          </div>
        )}
      </div>

      <div className="nx-vnote-badge mono">
        {sending ? (
          <span>Отправка...</span>
        ) : playbackError ? (
          <span>Ошибка</span>
        ) : (
          <>
            {unmutedPlaying ? <Volume2 size={11} /> : <VolumeX size={11} />}
            <span>{unmutedPlaying ? fmtSec(Math.max(0, duration - currentTime)) : fmtSec(duration)}</span>
          </>
        )}
      </div>
    </div>
  );
};
