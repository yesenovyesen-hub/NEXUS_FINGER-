import { useEffect, useRef } from 'react';
import { FileText, Images, Paperclip } from 'lucide-react';

const mediaTypes = 'image/*,video/mp4,video/webm,video/quicktime,video/ogg';
const actions = [
  { label: 'Прикрепить файл', Icon: FileText, accept: mediaTypes + ',.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.zip' },
  { label: 'Фото и видео', Icon: Images, accept: mediaTypes },
];

export function AttachmentMenu({ open, disabled, onOpenChange, onFile }: {
  open: boolean;
  disabled: boolean;
  onOpenChange: (open: boolean) => void;
  onFile: (file: File) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) onOpenChange(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onOpenChange(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open, onOpenChange]);

  return (
    <div className="nx-attach-menu" ref={root}>
      <button ref={trigger} type="button" className="nx-btn nx-btn-ghost nx-btn-icon nx-attach-trigger"
        aria-label="Вложения" aria-expanded={open} aria-controls="nx-attachment-actions"
        disabled={disabled} onClick={() => onOpenChange(!open)}>
        <Paperclip size={17} className="nx-attach-clip" aria-hidden />
        <svg className="nx-attach-lines" aria-hidden width="17" height="17" viewBox="0 0 24 24">
          <path d="M4 6h16M4 12h16M4 18h16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </button>
      <div id="nx-attachment-actions" className="nx-attach-pop" data-open={open} inert={!open} aria-label="Варианты вложения">
        {actions.map(({ label, Icon, accept }) => (
          <button key={label} type="button" onClick={() => {
            onOpenChange(false);
            trigger.current?.focus();
            if (!input.current) return;
            input.current.accept = accept;
            input.current.click();
          }}><Icon size={14} />{label}</button>
        ))}
      </div>
      <input ref={input} type="file" hidden onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (file) onFile(file);
      }} />
    </div>
  );
}
