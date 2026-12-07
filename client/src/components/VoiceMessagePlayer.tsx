import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { resolveAssetUrl } from '../api/client';

interface VoiceMessagePlayerProps {
  url?: string | null;
  durationSeconds: number;
}

function fmt(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export const VoiceMessagePlayer: React.FC<VoiceMessagePlayerProps> = ({ url, durationSeconds }) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(Math.max(1, durationSeconds || 1));
  const [rate, setRate] = useState<1 | 1.5 | 2>(1);

  const realUrl = url ? resolveAssetUrl(url) : '';

  // Simulated fallback ONLY for demo seed voice messages without a real audio URL
  useEffect(() => {
    if (realUrl || !playing) return;
    const id = window.setInterval(() => {
      setCurrentTime((prev) => {
        const next = prev + 0.25 * rate;
        if (next >= duration) {
          setPlaying(false);
          return 0;
        }
        return next;
      });
    }, 250);
    return () => window.clearInterval(id);
  }, [realUrl, playing, rate, duration]);

  const togglePlay = () => {
    if (!realUrl) {
      setPlaying((p) => !p);
      return;
    }
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
    } else {
      audio.playbackRate = rate;
      void audio.play().catch(() => setPlaying(false));
    }
  };

  const cycleRate = () => {
    const next: 1 | 1.5 | 2 = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1;
    setRate(next);
    if (audioRef.current) audioRef.current.playbackRate = next;
  };

  const seek = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const target = ratio * duration;
    setCurrentTime(target);
    if (audioRef.current && Number.isFinite(audioRef.current.duration)) {
      audioRef.current.currentTime = target;
    }
  };

  const progressPct = Math.min(100, (currentTime / Math.max(1, duration)) * 100);

  return (
    <div className="nx-voice-player" data-no-double-reaction>
      {realUrl && (
        <audio
          ref={audioRef}
          src={realUrl}
          preload="metadata"
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) setDuration(d);
          }}
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => {
            setPlaying(false);
            setCurrentTime(0);
          }}
        />
      )}
      <button
        type="button"
        className="nx-btn nx-btn-primary nx-btn-icon"
        style={{ borderRadius: '50%', width: 34, height: 34, flex: 'none' }}
        onClick={togglePlay}
        aria-label={playing ? 'Пауза' : 'Воспроизвести голосовое'}
      >
        {playing ? <Pause size={14} /> : <Play size={14} />}
      </button>
      <div style={{ flex: 1, minWidth: 110 }}>
        <div className="nx-voice-track" onClick={seek} role="slider" aria-label="Позиция воспроизведения" aria-valuenow={Math.round(currentTime)} aria-valuemin={0} aria-valuemax={Math.round(duration)}>
          <div className="nx-voice-fill" style={{ width: `${progressPct}%` }} />
        </div>
        <div className="mono" style={{ fontSize: 10.5, opacity: 0.78, marginTop: 4, display: 'flex', justifyContent: 'space-between' }}>
          <span>{fmt(currentTime)} / {fmt(duration)}</span>
        </div>
      </div>
      <button
        type="button"
        className="nx-voice-rate mono"
        onClick={cycleRate}
        title="Скорость воспроизведения"
      >
        {rate}x
      </button>
    </div>
  );
};
