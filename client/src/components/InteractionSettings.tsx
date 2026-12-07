import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, X } from 'lucide-react';
import { DEFAULT_INTERFACE, DEFAULT_REACTIONS, isReactionEmoji, type InterfacePreferences, type ReactionPreferences } from '../../../server/src/interactionPreferences';
import { EmojiLibrary } from './EmojiLibrary';
import type { EmojiPreferences } from '../types';

export type EmojiLibraryPreferences = {
  emojiPrefs: EmojiPreferences;
  onToggleFavoriteEmoji: (emoji: string) => void;
  onChangeSkinTone: (tone: string) => void;
};

export function InteractionDialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog ref={dialog} className="nx-interaction-dialog" aria-label={title}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="nx-interaction-dialog-inner">
        <header><h2>{title}</h2><button type="button" className="nx-btn nx-btn-ghost nx-btn-icon" onClick={onClose} aria-label="Закрыть"><X size={16} /></button></header>
        {children}
      </div>
    </dialog>
  );
}

export function InterfaceSettings({ value, onChange }: { value: InterfacePreferences; onChange: (patch: Partial<InterfacePreferences>) => void }) {
  return (
    <div className="nx-preference-form">
      <label>Режим управления <select className="nx-input" value={value.mode} onChange={(e) => onChange({ mode: e.target.value as InterfacePreferences['mode'] })}>
        <option value="standard">Обычное управление</option><option value="gestures">Управление жестами</option><option value="combined">Комбинированное управление</option>
      </select></label>
      <label><input type="checkbox" checked={value.resize} onChange={(e) => onChange({ resize: e.target.checked })} /> Изменение размеров панелей</label>
      <label><input type="checkbox" checked={value.gestures} onChange={(e) => onChange({ gestures: e.target.checked })} /> Жесты интерфейса</label>
      <label>Чувствительность жестов <select className="nx-input" value={value.sensitivity} disabled={!value.gestures || value.mode === 'standard'} onChange={(e) => onChange({ sensitivity: e.target.value as InterfacePreferences['sensitivity'] })}>
        <option value="low">Низкая</option><option value="medium">Средняя</option><option value="high">Высокая</option>
      </select></label>
      <label>Интенсивность анимации <select className="nx-input" value={value.animation} onChange={(e) => onChange({ animation: e.target.value as InterfacePreferences['animation'] })}>
        <option value="reduced">Сниженная</option><option value="standard">Обычная</option><option value="smooth">Плавная</option>
      </select></label>
      <div className="nx-preference-buttons">
        <button type="button" className="nx-btn nx-btn-sm" onClick={() => onChange({ widths: null })}>Сбросить размеры панелей</button>
        <button type="button" className="nx-btn nx-btn-sm" onClick={() => onChange(DEFAULT_INTERFACE)}>Восстановить настройки интерфейса</button>
      </div>
    </div>
  );
}

export function ReactionSettings({ value, onChange, library }: {
  value: ReactionPreferences;
  onChange: (patch: Partial<ReactionPreferences>) => void;
  library: EmojiLibraryPreferences;
}) {
  const [slot, setSlot] = useState<number | 'default' | null>(null);
  const [error, setError] = useState('');
  const choose = (target: typeof slot) => { setError(''); setSlot(target); };
  const swap = (from: number, to: number) => {
    const quick = [...value.quick];
    [quick[from], quick[to]] = [quick[to], quick[from]];
    onChange({ quick });
    choose(null);
  };
  return (
    <div className="nx-preference-form">
      <p className="nx-preference-note">Реакции видны участникам диалога в Nexus. В WhatsApp они не отправляются.</p>
      <ol className="nx-quick-slots">
        {value.quick.map((emoji, i) => (
          <li key={i}>
            <button type="button" className="nx-btn" aria-label={`Заменить реакцию ${i + 1}: ${emoji}`} aria-expanded={slot === i} onClick={() => choose(slot === i ? null : i)}>{emoji}</button>
            <button type="button" className="nx-btn nx-btn-icon" aria-label={`Переместить реакцию ${i + 1} выше`} disabled={i === 0} onClick={() => swap(i, i - 1)}><ArrowUp size={13} /></button>
            <button type="button" className="nx-btn nx-btn-icon" aria-label={`Переместить реакцию ${i + 1} ниже`} disabled={i === 4} onClick={() => swap(i, i + 1)}><ArrowDown size={13} /></button>
          </li>
        ))}
      </ol>
      <label><input type="checkbox" checked={value.doubleClick} onChange={(e) => onChange({ doubleClick: e.target.checked })} /> Реакция по двойному клику</label>
      <button type="button" className="nx-btn nx-btn-sm" aria-expanded={slot === 'default'} onClick={() => choose(slot === 'default' ? null : 'default')}>
        Реакция по умолчанию {value.defaultEmoji}
      </button>
      {slot !== null && <div className="nx-inline-emoji">
        <EmojiLibrary {...library} onSelectEmoji={(emoji) => {
          if (!isReactionEmoji(emoji)) { setError('Выберите один эмодзи.'); return; }
          if (slot === 'default') onChange({ defaultEmoji: emoji });
          else {
            if (value.quick.some((item, i) => item === emoji && i !== slot)) {
              setError('Этот эмодзи уже есть в быстрых реакциях.');
              return;
            }
            onChange({ quick: value.quick.map((item, i) => i === slot ? emoji : item) });
          }
          choose(null);
        }} />
        {error && <div role="alert">{error}</div>}
      </div>}
      <button type="button" className="nx-btn nx-btn-sm" onClick={() => { onChange(DEFAULT_REACTIONS); choose(null); }}>Восстановить реакции по умолчанию</button>
    </div>
  );
}
