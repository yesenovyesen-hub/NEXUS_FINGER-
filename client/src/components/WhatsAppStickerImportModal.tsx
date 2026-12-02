import React, { useState } from 'react';
import { Info, Upload, X } from 'lucide-react';

interface WhatsAppStickerImportModalProps {
  note: string;
  onImport: (files: File[], packName: string) => Promise<{ importedCount: number; skipped: string[] }>;
  onClose: () => void;
}

export const WhatsAppStickerImportModal: React.FC<WhatsAppStickerImportModalProps> = ({
  note,
  onImport,
  onClose,
}) => {
  const [packName, setPackName] = useState('Импорт WhatsApp');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ importedCount: number; skipped: string[] } | null>(null);

  const handleSubmit = async () => {
    if (!files.length) {
      setError('Выберите один или несколько файлов .webp или архив .wastickers / .zip.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await onImport(files, packName.trim() || 'Импорт WhatsApp');
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка импорта стикеров.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="nx-modal-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="nx-modal" role="dialog" aria-modal="true" aria-label="Импорт стикеров WhatsApp">
        <div className="nx-modal-header">
          <h3 className="nx-modal-title">Импорт стикеров WhatsApp</h3>
          <button type="button" className="nx-btn nx-btn-ghost nx-btn-icon" onClick={onClose} aria-label="Закрыть">
            <X size={16} />
          </button>
        </div>

        <div className="nx-alert nx-alert-amber">
          <Info size={16} style={{ flex: 'none', marginTop: 2 }} />
          <span>{note}</span>
        </div>

        {error && <div className="nx-alert nx-alert-red">{error}</div>}
        {result && (
          <div className="nx-alert nx-alert-green" style={{ flexDirection: 'column' }}>
            <div>Импортировано стикеров: {result.importedCount}</div>
            {result.skipped.length > 0 && (
              <div style={{ fontSize: 11.5, opacity: 0.9 }}>Пропущено: {result.skipped.join('; ')}</div>
            )}
          </div>
        )}

        <div className="nx-field">
          <label>Название импортируемого набора</label>
          <input className="nx-input" value={packName} onChange={(e) => setPackName(e.target.value)} maxLength={60} />
        </div>

        <div className="nx-field">
          <label>Файлы стикеров (.webp, .wastickers, .zip)</label>
          <label
            className="nx-btn"
            style={{
              height: 82,
              borderStyle: 'dashed',
              flexDirection: 'column',
              gap: 4,
              cursor: 'pointer',
            }}
          >
            <Upload size={18} />
            <span>{files.length ? `Выбрано файлов: ${files.length}` : 'Выбрать .webp или архив .wastickers / .zip'}</span>
            <input
              type="file"
              accept=".webp,.zip,.wastickers,image/webp,application/zip"
              multiple
              hidden
              onChange={(e) => {
                setFiles(Array.from(e.target.files || []));
                setError('');
                setResult(null);
              }}
            />
          </label>
          {files.length > 0 && (
            <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
              {files.map((f) => f.name).join(', ')}
            </div>
          )}
        </div>

        <div className="nx-modal-footer">
          <button type="button" className="nx-btn" onClick={onClose}>
            {result ? 'Готово' : 'Отмена'}
          </button>
          {!result && (
            <button type="button" className="nx-btn nx-btn-primary" disabled={busy} onClick={handleSubmit}>
              {busy ? 'Проверка и импорт...' : 'Импортировать'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
