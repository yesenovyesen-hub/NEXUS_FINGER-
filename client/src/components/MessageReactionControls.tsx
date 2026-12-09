import { useEffect, useRef, type KeyboardEvent } from 'react';
import { Plus, SmilePlus } from 'lucide-react';
import type { MessageReaction } from '../../../server/src/interactionPreferences';

export function ReactionChips({ reactions, currentId, names, onSelect }: {
  reactions: MessageReaction[];
  currentId: string;
  names: Map<string, string>;
  onSelect: (emoji: string) => void;
}) {
  const groups = new Map<string, string[]>();
  for (const { emoji, userId } of reactions) groups.set(emoji, [...(groups.get(emoji) || []), userId]);
  if (!groups.size) return null;
  return <div className="nx-reaction-chips" aria-label="Реакции на сообщение" data-no-double-reaction>
    {Array.from(groups, ([emoji, users]) => {
      const own = users.includes(currentId);
      const reactors = users.map((id) => id === currentId ? 'Вы' : names.get(id)).filter(Boolean).join(', ');
      const description = `${emoji}: ${users.length}${reactors ? ' · ' + reactors : ''}`;
      return <button type="button" key={emoji} aria-label={description} title={description}
        aria-pressed={own} className="nx-reaction-chip" onClick={() => onSelect(emoji)}>{emoji}<span>{users.length}</span></button>;
    })}
  </div>;
}

export function MessageReactionAction({ quick, own, open, onToggle, onSelect, onMore }: {
  quick: string[];
  own: string | undefined;
  open: boolean;
  onToggle: (open: boolean) => void;
  onSelect: (emoji: string) => void;
  onMore: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const picker = useRef<HTMLDivElement>(null);
  const onToggleRef = useRef(onToggle);
  onToggleRef.current = onToggle;
  useEffect(() => {
    if (!open) return;
    picker.current?.querySelector('button')?.focus({ preventScroll: true });
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) onToggleRef.current(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  const navigate = (event: KeyboardEvent) => {
    if (!open) return;
    if (event.key === 'Escape') {
      event.stopPropagation();
      onToggle(false);
      trigger.current?.focus();
    }
    const buttons = Array.from(picker.current?.querySelectorAll('button') || []);
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key) || !buttons.length) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 :
      (index + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length;
    buttons[next].focus();
  };
  return <div ref={root} className="nx-reaction-action" onKeyDown={navigate}>
    <button ref={trigger} type="button" className="nx-msg-act-btn" aria-label="Добавить реакцию" title="Реакция"
      aria-expanded={open} onClick={() => onToggle(!open)}><SmilePlus size={14} /></button>
    <div className="nx-reaction-picker" ref={picker} data-open={open} inert={!open} role="group" aria-label="Быстрые реакции">
      {quick.map((emoji) => <button type="button" key={emoji} aria-label={`Реакция ${emoji}`} aria-pressed={own === emoji}
        onClick={() => { onSelect(emoji); onToggle(false); trigger.current?.focus(); }}>{emoji}</button>)}
      <button type="button" aria-label="Все эмодзи" onClick={() => { onToggle(false); trigger.current?.focus(); onMore(); }}><Plus size={15} /></button>
    </div>
  </div>;
}
