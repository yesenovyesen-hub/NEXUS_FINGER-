import React, { useRef, useState } from 'react';
import { Play, Volume2, VolumeX } from 'lucide-react';
import { resolveAssetUrl } from '../api/client';

interface VideoNotePlayerProps {
  url: string;
  durationSeconds: number;
}

function fmtSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export const VideoNotePlayer: React.FC<VideoNotePlayerProps> = ({ url, durationSeconds }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [unmutedPlaying, setUnmutedPlaying] = useState(false);
  const [paused, setPaused] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(Math.max(1, durationSeconds || 1));

  const src = resolveAssetUrl(url);
  const radius = 101;
  const circumference = 2 * Math.PI * radius;
  const progress = unmutedPlaying ? Math.min(1, currentTime / Math.max(1, duration)) : 0;
  const dashOffset = circumference * (1 - progress);

  const handleTap = () => {
    const vid = videoRef.current;
    if (!vid) return;

    if (!unmutedPlaying) {
      // Telegram-style: tap circle to play from 0:00 with sound ON
      vid.muted = false;
      vid.loop = false;
      vid.currentTime = 0;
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
    <div className="nx-vnote-player" data-no-double-reaction onClick={handleTap} role="button" tabIndex={0}
      aria-label={unmutedPlaying ? (paused ? 'Продолжить видеокружок' : 'Пауза видеокружка') : 'Включить звук видеокружка'}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleTap();
        }
      }}
    >
      <svg className="nx-vnote-player-ring" viewBox="0 0 212 212" aria-hidden="true">
        <circle cx="106" cy="106" r={radius} className="nx-vnote-ring-bg" />
        {unmutedPlaying && (
          <circle
            cx="106"
            cy="106"
            r={radius}
            className="nx-vnote-ring-fg active"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
          />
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
          preload="metadata"
          className="nx-vnote-video"
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) setDuration(d);
          }}
          onTimeUpdate={(e) => {
            if (unmutedPlaying) setCurrentTime(e.currentTarget.currentTime);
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

        {paused && (
          <div className="nx-vnote-center-icon">
            <Play size={26} />
          </div>
        )}
      </div>

      <div className="nx-vnote-badge mono">
        {unmutedPlaying ? <Volume2 size={11} /> : <VolumeX size={11} />}
        <span>{unmutedPlaying ? fmtSec(Math.max(0, duration - currentTime)) : fmtSec(duration)}</span>
      </div>
    </div>
  );
};
