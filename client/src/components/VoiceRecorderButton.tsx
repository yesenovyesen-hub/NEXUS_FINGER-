import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, Send, X } from 'lucide-react';

interface VoiceRecorderButtonProps {
  disabled?: boolean;
  onRecorded: (file: File, durationSeconds: number) => Promise<void>;
  onError: (message: string) => void;
}

function pickSupportedAudioMime(): { mimeType: string; ext: string } {
  if (typeof MediaRecorder === 'undefined') {
    return { mimeType: 'audio/webm', ext: '.webm' };
  }
  const candidates: Array<{ mimeType: string; ext: string }> = [
    { mimeType: 'audio/webm;codecs=opus', ext: '.webm' },
    { mimeType: 'audio/webm', ext: '.webm' },
    { mimeType: 'audio/ogg;codecs=opus', ext: '.ogg' },
    { mimeType: 'audio/mp4', ext: '.m4a' },
  ];
  for (const c of candidates) {
    if (typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(c.mimeType)) {
      return c;
    }
  }
  return { mimeType: '', ext: '.webm' };
}

function formatSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export const VoiceRecorderButton: React.FC<VoiceRecorderButtonProps> = ({
  disabled = false,
  onRecorded,
  onError,
}) => {
  const [recording, setRecording] = useState(false);
  const [sending, setSending] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const startedAtRef = useRef<number>(0);
  const cancelledRef = useRef(false);
  const mimeRef = useRef<{ mimeType: string; ext: string }>({ mimeType: 'audio/webm', ext: '.webm' });

  const stopTracks = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!recording) return;
    const id = window.setInterval(() => {
      const sec = (Date.now() - startedAtRef.current) / 1000;
      setElapsedSec(sec);
      if (sec >= 300) {
        // Auto-stop at 5 minutes
        recorderRef.current?.stop();
      }
    }, 200);
    return () => window.clearInterval(id);
  }, [recording]);

  useEffect(() => {
    return () => {
      cancelledRef.current = true;
      try {
        if (recorderRef.current && recorderRef.current.state !== 'inactive') {
          recorderRef.current.stop();
        }
      } catch {
        // ignore
      }
      stopTracks();
    };
  }, [stopTracks]);

  const startRecording = async () => {
    if (disabled || recording || sending) return;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      onError('Запись голосовых не поддерживается в этом браузере (требуется HTTPS и микрофон).');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const chosen = pickSupportedAudioMime();
      mimeRef.current = chosen;
      chunksRef.current = [];
      cancelledRef.current = false;

      const recorder = chosen.mimeType
        ? new MediaRecorder(stream, { mimeType: chosen.mimeType })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        stopTracks();
        setRecording(false);
        const duration = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
        if (cancelledRef.current) {
          chunksRef.current = [];
          return;
        }
        const rawType = recorder.mimeType || mimeRef.current.mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: rawType });
        chunksRef.current = [];
        if (blob.size < 256) {
          onError('Запись слишком короткая.');
          return;
        }
        const ext = rawType.includes('mp4') ? '.m4a' : rawType.includes('ogg') ? '.ogg' : '.webm';
        const file = new File([blob], `voice-${Date.now()}${ext}`, { type: rawType });
        setSending(true);
        void onRecorded(file, duration)
          .catch((err) => {
            onError(err instanceof Error ? err.message : 'Не удалось отправить голосовое сообщение.');
          })
          .finally(() => {
            setSending(false);
          });
      };

      startedAtRef.current = Date.now();
      setElapsedSec(0);
      recorderRef.current = recorder;
      recorder.start(250);
      setRecording(true);
    } catch (err) {
      stopTracks();
      const name = (err as { name?: string })?.name;
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        onError('Доступ к микрофону запрещён. Разрешите микрофон в настройках браузера.');
      } else {
        onError('Не удалось включить микрофон.');
      }
    }
  };

  const cancelRecording = () => {
    cancelledRef.current = true;
    try {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      } else {
        stopTracks();
        setRecording(false);
      }
    } catch {
      stopTracks();
      setRecording(false);
    }
  };

  const finishAndSend = () => {
    cancelledRef.current = false;
    try {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
    } catch {
      stopTracks();
      setRecording(false);
    }
  };

  if (recording) {
    return (
      <div className="nx-voice-rec-bar" role="status" aria-live="polite">
        <span className="nx-voice-rec-dot" />
        <span className="mono" style={{ fontSize: 12.5, fontWeight: 600 }}>
          {formatSec(elapsedSec)}
        </span>
        <button
          type="button"
          className="nx-btn nx-btn-ghost nx-btn-icon"
          style={{ width: 32, height: 32 }}
          onClick={cancelRecording}
          title="Отменить запись"
          aria-label="Отменить запись"
        >
          <X size={15} />
        </button>
        <button
          type="button"
          className="nx-btn nx-btn-primary nx-btn-icon"
          style={{ width: 32, height: 32 }}
          onClick={finishAndSend}
          title="Отправить голосовое"
          aria-label="Отправить голосовое"
        >
          <Send size={14} />
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      className="nx-btn nx-btn-ghost nx-btn-icon"
      disabled={disabled || sending}
      onClick={() => void startRecording()}
      title="Записать голосовое сообщение"
      aria-label="Записать голосовое сообщение"
    >
      <Mic size={17} />
    </button>
  );
};
