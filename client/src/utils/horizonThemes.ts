/**
 * Dual-mode accent theme engine adapted & optimized from GoyDevv/Horizon-Android (launcher/src/themes.rs).
 * Generates WCAG-checked surface, bubble, and accent CSS tokens on top of both Light and Dark themes.
 */
import type { ThemeAccent } from '../types';

export interface ThemeAccentPreset {
  value: ThemeAccent;
  label: string;
  hue: number | null;
  swatch: string;
}

export const THEME_ACCENT_PRESETS: ThemeAccentPreset[] = [
  { value: 'default', label: 'Стандарт', hue: null, swatch: 'linear-gradient(135deg, #161719 50%, #e5e5de 50%)' },
  { value: 'violet', label: 'Фиолетовая', hue: 266, swatch: '#7c3aed' },
  { value: 'indigo', label: 'Индиго', hue: 238, swatch: '#4f46e5' },
  { value: 'blue', label: 'Синяя', hue: 212, swatch: '#2563eb' },
  { value: 'teal', label: 'Бирюзовая', hue: 176, swatch: '#0d9488' },
  { value: 'green', label: 'Зелёная', hue: 140, swatch: '#16a34a' },
  { value: 'amber', label: 'Янтарная', hue: 36, swatch: '#d97706' },
  { value: 'red', label: 'Красная', hue: 356, swatch: '#e11d48' },
  { value: 'pink', label: 'Розовая', hue: 322, swatch: '#db2777' },
];

export const VALID_THEME_ACCENTS = new Set<ThemeAccent>(THEME_ACCENT_PRESETS.map((p) => p.value));

const MANAGED_CSS_VARS = [
  '--bg-canvas',
  '--bg-panel',
  '--bg-elevated',
  '--bg-soft',
  '--bg-hover',
  '--bg-selected',
  '--bg-chat',
  '--border',
  '--border-strong',
  '--accent',
  '--accent-hover',
  '--accent-fg',
  '--bubble-in',
  '--bubble-in-border',
  '--bubble-out',
  '--bubble-out-ink',
  '--check-bubble-sent',
  '--check-bubble-delivered',
  '--check-bubble-read',
] as const;

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hue = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  const sector = Math.floor(hue / 60);
  if (sector === 0) [r, g, b] = [c, x, 0];
  else if (sector === 1) [r, g, b] = [x, c, 0];
  else if (sector === 2) [r, g, b] = [0, c, x];
  else if (sector === 3) [r, g, b] = [0, x, c];
  else if (sector === 4) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const clampByte = (v: number) => Math.round(Math.max(0, Math.min(1, v + m)) * 255);
  return [clampByte(r), clampByte(g), clampByte(b)];
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

export function hslToHex(h: number, s: number, l: number): string {
  const [r, g, b] = hslToRgb(h, s, l);
  return rgbToHex(r, g, b);
}

function relativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const nums = [0, 2, 4].map((i) => parseInt(clean.slice(i, i + 2), 16) / 255);
  const lin = nums.map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

export function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const bright = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return (bright + 0.05) / (dark + 0.05);
}

/** Horizon-style contrast solver: nudges lightness in `step` direction until `good` holds. */
function fitLightness(h: number, s: number, startL: number, good: (hex: string) => boolean, step: 1 | -1): string {
  let l = startL;
  for (let i = 0; i < 100; i += 1) {
    const hex = hslToHex(h, s, l);
    if (good(hex) || l <= 0.04 || l >= 0.96) return hex;
    l += step * 0.01;
  }
  return hslToHex(h, s, Math.max(0.04, Math.min(0.96, l)));
}

export function buildAccentTokens(accent: ThemeAccent, isDark: boolean): Record<string, string> | null {
  const preset = THEME_ACCENT_PRESETS.find((p) => p.value === accent);
  if (!preset || preset.hue === null) return null;

  const h = preset.hue;
  const white = '#ffffff';

  if (!isDark) {
    const bubbleOut = fitLightness(h, 0.68, 0.44, (c) => contrastRatio(white, c) >= 4.7, -1);
    const accentHover = fitLightness(h, 0.7, 0.36, (c) => contrastRatio(white, c) >= 5.5, -1);
    return {
      '--bg-canvas': hslToHex(h, 0.28, 0.95),
      '--bg-panel': hslToHex(h, 0.35, 0.99),
      '--bg-elevated': hslToHex(h, 0.3, 0.97),
      '--bg-soft': hslToHex(h, 0.28, 0.92),
      '--bg-hover': hslToHex(h, 0.3, 0.89),
      '--bg-selected': hslToHex(h, 0.34, 0.9),
      '--bg-chat': hslToHex(h, 0.32, 0.96),
      '--border': hslToHex(h, 0.24, 0.86),
      '--border-strong': hslToHex(h, 0.26, 0.76),
      '--accent': bubbleOut,
      '--accent-hover': accentHover,
      '--accent-fg': white,
      '--bubble-in': white,
      '--bubble-in-border': hslToHex(h, 0.25, 0.87),
      '--bubble-out': bubbleOut,
      '--bubble-out-ink': '#f9fbff',
      '--check-bubble-sent': 'rgba(249, 251, 255, 0.72)',
      '--check-bubble-delivered': 'rgba(249, 251, 255, 0.94)',
      '--check-bubble-read': hslToHex(h, 0.85, 0.82),
    };
  }

  const page = hslToHex(h, 0.3, 0.08);
  const bubbleOut = fitLightness(h, 0.6, 0.38, (c) => contrastRatio('#f5f8ff', c) >= 4.7, -1);
  const accentPrimary = fitLightness(h, 0.72, 0.62, (c) => contrastRatio(c, page) >= 4.5, 1);
  const accentHover = fitLightness(h, 0.74, 0.7, (c) => contrastRatio(c, page) >= 5.2, 1);
  const accentFg = contrastRatio('#0a0e14', accentPrimary) >= 4.5 ? '#0a0e14' : white;

  return {
    '--bg-canvas': hslToHex(h, 0.32, 0.065),
    '--bg-panel': hslToHex(h, 0.28, 0.1),
    '--bg-elevated': hslToHex(h, 0.28, 0.13),
    '--bg-soft': hslToHex(h, 0.26, 0.165),
    '--bg-hover': hslToHex(h, 0.28, 0.205),
    '--bg-selected': hslToHex(h, 0.3, 0.19),
    '--bg-chat': page,
    '--border': hslToHex(h, 0.24, 0.21),
    '--border-strong': hslToHex(h, 0.26, 0.3),
    '--accent': accentPrimary,
    '--accent-hover': accentHover,
    '--accent-fg': accentFg,
    '--bubble-in': hslToHex(h, 0.26, 0.14),
    '--bubble-in-border': hslToHex(h, 0.24, 0.23),
    '--bubble-out': bubbleOut,
    '--bubble-out-ink': '#f5f8ff',
    '--check-bubble-sent': 'rgba(245, 248, 255, 0.68)',
    '--check-bubble-delivered': 'rgba(245, 248, 255, 0.92)',
    '--check-bubble-read': hslToHex(h, 0.85, 0.76),
  };
}

export function applyAccentTokensToDom(accent: ThemeAccent, isDark: boolean): void {
  const root = document.documentElement;
  const tokens = buildAccentTokens(accent, isDark);
  if (!tokens) {
    root.removeAttribute('data-accent');
    for (const key of MANAGED_CSS_VARS) {
      root.style.removeProperty(key);
    }
    return;
  }
  root.setAttribute('data-accent', accent);
  for (const [key, value] of Object.entries(tokens)) {
    root.style.setProperty(key, value);
  }
}
