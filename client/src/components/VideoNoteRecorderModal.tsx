import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, Send, Square, Video, X } from 'lucide-react';

interface VideoNoteRecorderModalProps {
  onRecorded: (file: File, durationSeconds: number) => Promise<void>;
  onClose: () => void;
}

const MAX_VIDEO_NOTE_SECONDS = 60;

function pickSupportedVideoMime(): { mimeType: string; ext: string } {
  if (typeof MediaRecorder === 'undefined') {
    return { mimeType: 'video/mp4', ext: '.mp4' };
  }
  // Prefer MP4 (H.264/AAC) first so circles play natively on iOS Safari, Android Chrome, and Desktop browsers.
  const candidates: Array<{ mimeType: string; ext: string }> = [
    { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: '.mp4' },
    { mimeType: 'video/mp4;codecs=avc1,mp4a.40.2', ext: '.mp4' },
    { mimeType: 'video/mp4', ext: '.mp4' },
    { mimeType: 'video/webm;codecs=vp8,opus', ext: '.webm' },
    { mimeType: 'video/webm;codecs=vp9,opus', ext: '.webm' },
    { mimeType: 'video/webm', ext: '.webm' },
  ];
  for (const c of candidates) {
    if (typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(c.mimeType)) {
      return c;
    }
  }
  return { mimeType: '', ext: '.mp4' };
}

function fmtSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export const VideoNoteRecorderModal: React.FC<VideoNoteRecorderModalProps> = ({ onRecorded, onClose }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const startedAtRef = useRef<number>(0);
  const cancelledRef = useRef(false);

  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [ready, setReady] = useState(false);
  const [recording, setRecording] = useState(false);
  const [sending, setSending] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState('');

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  const initCamera = useCallback(
    async (mode: 'user' | 'environment') => {
      stopStream();
      setReady(false);
      setError('');
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        setError('Запись видеокружков не поддерживается в этом браузере (нужны HTTPS, камера и микрофон).');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: mode,
            width: { ideal: 480 },
            height: { ideal: 480 },
          },
          audio: true,
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setReady(true);
      } catch (err) {
        const name = (err as { name?: string })?.name;
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setError('Доступ к камере и микрофону запрещён. Разрешите их в настройках браузера.');
        } else {
          setError('Не удалось включить камеру или микрофон.');
        }
      }
    },
    [stopStream]
  );

  useEffect(() => {
    void initCamera(facing);
    return () => {
      cancelledRef.current = true;
      try {
        if (recorderRef.current && recorderRef.current.state !== 'inactive') {
          recorderRef.current.stop();
        }
      } catch {
        // ignore
      }
      stopStream();
    };
  }, [facing, initCamera, stopStream]);

  useEffect(() => {
    if (!recording) return;
    let rafId = 0;
    const tick = () => {
      const sec = (Date.now() - startedAtRef.current) / 1000;
      setElapsed(sec);
      if (sec >= MAX_VIDEO_NOTE_SECONDS) {
        try {
          if (recorderRef.current && recorderRef.current.state !== 'inactive') {
            recorderRef.current.stop();
          }
        } catch {
          // ignore
        }
        return;
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [recording]);

  const startRecording = () => {
    if (!ready || !streamRef.current || recording || sending) return;
    setError('');
    chunksRef.current = [];
    cancelledRef.current = false;
    const chosen = pickSupportedVideoMime();

    try {
      const recorder = chosen.mimeType
        ? new MediaRecorder(streamRef.current, { mimeType: chosen.mimeType, videoBitsPerSecond: 900_000 })
        : new MediaRecorder(streamRef.current, { videoBitsPerSecond: 900_000 });

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        setRecording(false);
        const duration = Math.max(1, Math.min(MAX_VIDEO_NOTE_SECONDS, Math.round((Date.now() - startedAtRef.current) / 1000)));
        if (cancelledRef.current) {
          chunksRef.current = [];
          return;
        }
        const rawMime = recorder.mimeType || chosen.mimeType || 'video/mp4';
        const baseMime = rawMime.split(';')[0].trim().toLowerCase();
        const normalizedMime =
          baseMime === 'video/mp4' || baseMime === 'video/quicktime' || baseMime.includes('mp4')
            ? 'video/mp4'
            : 'video/webm';
        const blob = new Blob(chunksRef.current, { type: normalizedMime });
        chunksRef.current = [];
        if (blob.size < 1024) {
          setError('Видеокружок слишком короткий.');
          return;
        }
        const ext = normalizedMime === 'video/mp4' ? '.mp4' : '.webm';
        const file = new File([blob], `circle-${Date.now()}${ext}`, { type: normalizedMime });
        setSending(true);
        stopStream();
        // Hand off immediately so the chat renders an optimistic circle right away
        onClose();
        void onRecorded(file, duration).catch(() => {
          // Errors are surfaced via toast in App.tsx
        });
      };

      startedAtRef.current = Date.now();
      setElapsed(0);
      recorderRef.current = recorder;
      recorder.start(250);
      setRecording(true);
    } catch {
      setError('Не удалось начать запись видеокружка.');
    }
  };

  const stopAndSend = () => {
    cancelledRef.current = false;
    try {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
    } catch {
      // ignore
    }
  };

  const handleClose = () => {
    cancelledRef.current = true;
    try {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
    } catch {
      // ignore
    }
    stopStream();
    onClose();
  };

  const radius = 114;
  const circumference = 2 * Math.PI * radius;
  const progress = Math.min(1, elapsed / MAX_VIDEO_NOTE_SECONDS);
  const dashOffset = circumference * (1 - progress);

  return (
    <div className="nx-modal-backdrop" onClick={(e) => e.target === e.currentTarget && !sending && handleClose()}>
      <div className="nx-modal nx-vnote-modal" role="dialog" aria-modal="true" aria-label="Запись видеокружка">
        <div className="nx-modal-header">
          <h3 className="nx-modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Video size={17} />
            <span>Видеокружок</span>
          </h3>
          <button type="button" className="nx-btn nx-btn-ghost nx-btn-icon" onClick={handleClose} disabled={sending} aria-label="Закрыть">
            <X size={16} />
          </button>
        </div>

        {error && <div className="nx-alert nx-alert-red">{error}</div>}

        <div className="nx-vnote-stage">
          <div className="nx-vnote-ring-wrap">
            <svg className="nx-vnote-ring-svg" viewBox="0 0 240 240" aria-hidden="true">
              <circle cx="120" cy="120" r={radius} className="nx-vnote-ring-bg" />
              <circle
                cx="120"
                cy="120"
                r={radius}
                className={`nx-vnote-ring-fg ${recording ? 'active' : ''}`}
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
              />
            </svg>
            <div className="nx-vnote-circle-preview">
              <video
                ref={videoRef}
                autoPlay
                muted
                playsInline
                disablePictureInPicture
                controlsList="nodownload nofullscreen noremoteplayback"
                className="nx-vnote-video"
                style={{ transform: facing === 'user' ? 'scaleX(-1)' : 'none' }}
              />
              {!ready && !error && (
                <div className="nx-vnote-loading mono">Камера...</div>
              )}
            </div>
          </div>

          <div className="mono" style={{ fontSize: 13, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
            {recording && <span className="nx-voice-rec-dot" />}
            <span>
              {sending
                ? 'Отправка видеокружка...'
                : recording
                  ? `${fmtSec(elapsed)} / 1:00`
                  : 'Нажмите «Записать» (до 60 сек)'}
            </span>
          </div>
        </div>

        <div className="nx-vnote-controls">
          <button
            type="button"
            className="nx-btn"
            disabled={recording || sending}
            onClick={() => setFacing((f) => (f === 'user' ? 'environment' : 'user'))}
            title="Переключить камеру"
          >
            <RefreshCw size={14} />
            <span>Камера</span>
          </button>

          {!recording ? (
            <button
              type="button"
              className="nx-btn nx-btn-primary"
              disabled={!ready || sending}
              onClick={startRecording}
            >
              <Video size={14} />
              <span>Записать</span>
            </button>
          ) : (
            <button
              type="button"
              className="nx-btn nx-btn-primary"
              disabled={sending}
              onClick={stopAndSend}
            >
              <Send size={14} />
              <span>Отправить</span>
            </button>
          )}

          {recording && (
            <button
              type="button"
              className="nx-btn nx-btn-danger"
              disabled={sending}
              onClick={handleClose}
              title="Отменить запись"
            >
              <Square size={13} />
              <span>Отмена</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
