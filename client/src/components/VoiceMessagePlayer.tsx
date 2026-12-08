import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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

/** Deterministic Swiss waveform bars seeded from audio URL / duration so each voice note has a natural rhythm */
function buildWaveformBars(seedKey: string, count = 28): number[] {
  let h = 2166136261;
  for (let i = 0; i < seedKey.length; i++) {
    h ^= seedKey.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const bars: number[] = [];
  for (let i = 0; i < count; i++) {
    h ^= h << 13;
    h ^= h >>> 17;
    h ^= h << 5;
    const norm = ((h >>> 0) % 1000) / 1000;
    // Smooth envelope (slightly taller in middle, natural variation)
    const env = 0.45 + 0.55 * Math.sin(((i + 1) / (count + 1)) * Math.PI);
    const height = Math.round((0.26 + norm * 0.74 * env) * 100);
    bars.push(Math.max(22, Math.min(100, height)));
  }
  return bars;
}

export const VoiceMessagePlayer: React.FC<VoiceMessagePlayerProps> = ({ url, durationSeconds }) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  const [playing, setPlaying] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(Math.max(1, durationSeconds || 1));
  const [rate, setRate] = useState<1 | 1.5 | 2>(1);

  const realUrl = url ? resolveAssetUrl(url) : '';
  const bars = useMemo(() => buildWaveformBars(`${url || 'demo'}-${durationSeconds}`, 28), [url, durationSeconds]);

  // Smooth 60fps progress while real audio plays (HTML5 timeupdate only fires ~4x/sec)
  useEffect(() => {
    if (!realUrl || !playing) return;
    let raf = 0;
    const tick = () => {
      const audio = audioRef.current;
      if (audio && !draggingRef.current) {
        setCurrentTime(audio.currentTime);
        if (Number.isFinite(audio.duration) && audio.duration > 0) {
          setDuration(audio.duration);
        }
      }
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [realUrl, playing]);

  // Simulated fallback ONLY for demo seed voice messages without a real audio URL
  useEffect(() => {
    if (realUrl || !playing) return;
    const id = window.setInterval(() => {
      if (draggingRef.current) return;
      setCurrentTime((prev) => {
        const next = prev + 0.1 * rate;
        if (next >= duration) {
          setPlaying(false);
          return 0;
        }
        return next;
      });
    }, 100);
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

  const resolveEffectiveDuration = useCallback(() => {
    const audio = audioRef.current;
    if (audio && Number.isFinite(audio.duration) && audio.duration > 0) {
      return audio.duration;
    }
    return Math.max(0.5, duration);
  }, [duration]);

  const seekToClientX = useCallback(
    (clientX: number, commitToAudio: boolean) => {
      const el = trackRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      const total = resolveEffectiveDuration();
      const target = ratio * total;
      setCurrentTime(target);
      if (commitToAudio && audioRef.current) {
        try {
          audioRef.current.currentTime = target;
        } catch {
          // ignore if audio not seekable yet
        }
      }
    },
    [resolveEffectiveDuration]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    draggingRef.current = true;
    setDragging(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    seekToClientX(e.clientX, true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    e.stopPropagation();
    seekToClientX(e.clientX, true);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    e.stopPropagation();
    seekToClientX(e.clientX, true);
    draggingRef.current = false;
    setDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const total = resolveEffectiveDuration();
    const step = Math.max(1, total * 0.08);
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const next = Math.min(total, Math.max(0, currentTime + (e.key === 'ArrowRight' ? step : -step)));
      setCurrentTime(next);
      if (audioRef.current) {
        try {
          audioRef.current.currentTime = next;
        } catch {
          // ignore
        }
      }
    }
  };

  const totalDur = Math.max(0.5, duration);
  const progressRatio = Math.min(1, Math.max(0, currentTime / totalDur));
  const progressPct = progressRatio * 100;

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
          onDurationChange={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) setDuration(d);
          }}
          onTimeUpdate={(e) => {
            if (!draggingRef.current) setCurrentTime(e.currentTarget.currentTime);
          }}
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
        className="nx-voice-play-btn"
        onClick={togglePlay}
        aria-label={playing ? 'Пауза' : 'Воспроизвести голосовое'}
      >
        {playing ? <Pause size={15} /> : <Play size={15} style={{ marginLeft: 2 }} />}
      </button>

      <div className="nx-voice-main">
        <div
          ref={trackRef}
          className={`nx-voice-scrubber ${dragging ? 'dragging' : ''}`}
          role="slider"
          tabIndex={0}
          aria-label="Перемотка голосового сообщения"
          aria-valuemin={0}
          aria-valuemax={Math.round(totalDur)}
          aria-valuenow={Math.round(currentTime)}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onKeyDown={handleKeyDown}
        >
          <div className="nx-voice-bars" aria-hidden="true">
            {bars.map((h, i) => {
              const barPos = (i + 0.5) / bars.length;
              const filled = barPos <= progressRatio;
              return (
                <span
                  key={i}
                  className={`nx-voice-bar ${filled ? 'filled' : ''}`}
                  style={{ height: `${h}%` }}
                />
              );
            })}
          </div>
          <span className="nx-voice-thumb" style={{ left: `${progressPct}%` }} aria-hidden="true" />
        </div>

        <div className="nx-voice-meta mono">
          <span>
            {fmt(currentTime)} / {fmt(totalDur)}
          </span>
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
