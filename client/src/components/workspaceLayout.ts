import { useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react';
import type { InterfacePreferences } from '../../../server/src/interactionPreferences';

export const DEFAULT_WIDTHS = { sidebar: 348, inspector: 300 };
const MIN_SIDEBAR = 244;
const MIN_INSPECTOR = 232;
const MIN_MAIN = 440;
type Side = 'sidebar' | 'inspector';
type Widths = typeof DEFAULT_WIDTHS;
type Mode = Side | 'gesture';
const thresholds = {
  low: { distance: 110, flick: 56, speed: 0.85 },
  medium: { distance: 84, flick: 46, speed: 0.66 },
  high: { distance: 66, flick: 38, speed: 0.52 },
};

function constrain(preferred: Widths, space: number, docked: boolean, side: Side = 'sidebar'): Widths {
  const limit = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
  const inspector = limit(preferred.inspector, MIN_INSPECTOR, 440);
  const sidebar = limit(preferred.sidebar, MIN_SIDEBAR, 510);
  const fittedSidebar = limit(sidebar, MIN_SIDEBAR, space - MIN_MAIN - (docked ? (side === 'sidebar' ? inspector : MIN_INSPECTOR) : 0));
  const fittedInspector = docked ? limit(inspector, MIN_INSPECTOR, space - MIN_MAIN - fittedSidebar) : inspector;
  return { sidebar: fittedSidebar, inspector: fittedInspector };
}

export function useWorkspaceLayout({ ready, docked, inspectorOpen, preferences, onInspectorChange, onWidths }: {
  ready: boolean;
  docked: boolean;
  inspectorOpen: boolean;
  preferences: InterfacePreferences;
  onInspectorChange: (open: boolean) => void;
  onWidths: (widths: Widths) => void;
}) {
  const shell = useRef<HTMLDivElement>(null);
  const visible = useRef(DEFAULT_WIDTHS);
  const drag = useRef<{
    mode: Mode; pointer: number; x: number; y: number; time: number;
    samples: Array<{ x: number; time: number }>; widths: Widths; moved: boolean; cancelled: boolean;
  } | null>(null);
  const preferred = preferences.widths || DEFAULT_WIDTHS;
  const paint = (widths: Widths) => {
    visible.current = widths;
    shell.current?.style.setProperty('--nx-sidebar-width', widths.sidebar + 'px');
    shell.current?.style.setProperty('--nx-inspector-width', widths.inspector + 'px');
    shell.current?.querySelector('[data-divider="sidebar"]')?.setAttribute('aria-valuenow', String(widths.sidebar));
    shell.current?.querySelector('[data-divider="inspector"]')?.setAttribute('aria-valuenow', String(widths.inspector));
  };
  useLayoutEffect(() => {
    const element = shell.current;
    if (!element) return;
    const fit = () => { if (!drag.current) paint(constrain(preferred, element.clientWidth, docked, 'inspector')); };
    fit();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null;
    observer?.observe(element);
    return () => observer?.disconnect();
  }, [ready, docked, preferred]);

  const start = (event: PointerEvent<HTMLElement>, mode: Mode) => {
    if (!event.isPrimary || event.button !== 0 || drag.current) return;
    const el = shell.current;
    if (!el) return;
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      mode, pointer: event.pointerId, x: event.clientX, y: event.clientY, time: event.timeStamp,
      samples: [{ x: event.clientX, time: event.timeStamp }], widths: visible.current, moved: false, cancelled: false,
    };
    if (mode !== 'gesture') el.dataset.resizing = mode;
  };

  const move = (event: PointerEvent<HTMLElement>) => {
    const state = drag.current, el = shell.current;
    if (!state || !el || state.pointer !== event.pointerId || state.cancelled) return;
    const delta = event.clientX - state.x;
    if (state.mode !== 'gesture') {
      const side = state.mode;
      state.moved ||= Math.abs(delta) >= 2;
      paint(constrain({ ...state.widths, [side]: Math.round(state.widths[side] + (side === 'sidebar' ? delta : -delta)) }, el.clientWidth, docked, side));
      return;
    }
    const vertical = Math.abs(event.clientY - state.y);
    if (!state.moved && vertical > 12 && vertical > Math.abs(delta)) { state.cancelled = true; return; }
    const distance = delta * (inspectorOpen ? 1 : -1);
    state.samples.push({ x: event.clientX, time: event.timeStamp });
    state.samples = state.samples.filter((sample) => sample.time >= event.timeStamp - 110);
    if (!state.moved && (distance < 14 || distance < vertical * 1.45)) return;
    state.moved = true;
    el.dataset.gesture = 'true';
    const preview = Math.max(0, distance * 0.85);
    el.style.setProperty('--nx-inspector-travel', Math.min(state.widths.inspector, inspectorOpen ? preview : Math.max(0, state.widths.inspector - preview)) + 'px');
  };

  const finish = (event: PointerEvent<HTMLElement>, cancel: boolean) => {
    const state = drag.current, el = shell.current;
    if (!state || !el || state.pointer !== event.pointerId) return;
    drag.current = null;
    delete el.dataset.resizing;
    delete el.dataset.gesture;
    el.style.removeProperty('--nx-inspector-travel');
    if (state.mode !== 'gesture') {
      if (!cancel && state.moved) onWidths(visible.current);
      else paint(constrain(preferred, el.clientWidth, docked, 'inspector'));
      return;
    }
    if (cancel || state.cancelled || !state.moved) return;
    const sign = inspectorOpen ? 1 : -1;
    const distance = (event.clientX - state.x) * sign;
    const vertical = Math.abs(event.clientY - state.y);
    const recent = state.samples.find((sample) => sample.time >= event.timeStamp - 110);
    const speed = recent ? ((event.clientX - recent.x) * sign) / Math.max(10, event.timeStamp - recent.time) : 0;
    const limit = thresholds[preferences.sensitivity];
    if (distance > vertical * 1.45 && (distance >= limit.distance || (distance >= limit.flick && speed >= limit.speed))) {
      onInspectorChange(!inspectorOpen);
    }
  };

  const resizeWithKeyboard = (event: KeyboardEvent<HTMLElement>, side: Side) => {
    if (!shell.current || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const direction = (event.key === 'ArrowLeft' ? -1 : 1) * (side === 'sidebar' ? 1 : -1);
    const width = event.key === 'Home' ? 200 : event.key === 'End' ? 650 : visible.current[side] + direction * (event.shiftKey ? 32 : 12);
    const next = constrain({ ...visible.current, [side]: width }, shell.current.clientWidth, docked, side);
    paint(next);
    onWidths(next);
  };

  const pointerProps = (mode: Mode) => ({
    onPointerDown: (event: PointerEvent<HTMLElement>) => start(event, mode),
    onPointerMove: move,
    onPointerUp: (event: PointerEvent<HTMLElement>) => finish(event, false),
    onPointerCancel: (event: PointerEvent<HTMLElement>) => finish(event, true),
    onLostPointerCapture: (event: PointerEvent<HTMLElement>) => finish(event, true),
  });
  const divider = (side: Side) => ({
    ...pointerProps(side),
    role: 'separator',
    tabIndex: 0,
    'aria-orientation': 'vertical' as const,
    'aria-label': side === 'sidebar' ? 'Ширина списка диалогов' : 'Ширина панели контакта',
    'aria-valuemin': side === 'sidebar' ? MIN_SIDEBAR : MIN_INSPECTOR,
    'aria-valuemax': side === 'sidebar' ? 510 : 440,
    'aria-valuenow': visible.current[side],
    'data-divider': side,
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => resizeWithKeyboard(event, side),
  });
  return { shell, divider, gesture: pointerProps('gesture') };
}
