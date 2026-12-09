/**
 * Curated dual-mode (Light + Dark) themes for NEXUS 2.0:
 * Standard (Swiss monochrome), Rosé Pine, Sunset, and Nord Slate.
 * Every palette is calibrated for calm, low-glare daylight readability and rich dark contrast (WCAG AA >= 4.5:1).
 */
import type { ThemeAccent } from '../types';

export interface ThemeTokenSet {
  '--bg-canvas': string;
  '--bg-panel': string;
  '--bg-elevated': string;
  '--bg-soft': string;
  '--bg-hover': string;
  '--bg-selected': string;
  '--bg-chat': string;
  '--border': string;
  '--border-strong': string;
  '--ink': string;
  '--ink-secondary': string;
  '--ink-muted': string;
  '--accent': string;
  '--accent-hover': string;
  '--accent-fg': string;
  '--bubble-in': string;
  '--bubble-in-border': string;
  '--bubble-out': string;
  '--bubble-out-ink': string;
  '--check-bubble-sent': string;
  '--check-bubble-delivered': string;
  '--check-bubble-read': string;
}

export interface ThemeAccentPreset {
  value: ThemeAccent;
  label: string;
  swatch: string;
  light?: ThemeTokenSet;
  dark?: ThemeTokenSet;
}

export const THEME_ACCENT_PRESETS: ThemeAccentPreset[] = [
  {
    value: 'default',
    label: 'Стандарт',
    swatch: 'linear-gradient(135deg, #161719 50%, #e5e5de 50%)',
  },
  {
    value: 'rose-pine',
    label: 'Rosé Pine',
    swatch: 'linear-gradient(135deg, #b86875 50%, #3b7a70 50%)',
    light: {
      '--bg-canvas': '#f3eeec',
      '--bg-panel': '#fdfbfb',
      '--bg-elevated': '#f8f4f2',
      '--bg-soft': '#ece5e3',
      '--bg-hover': '#e4dbd8',
      '--bg-selected': '#ece1e2',
      '--bg-chat': '#f8f5f3',
      '--border': '#e3d9d7',
      '--border-strong': '#cbbdbb',
      '--ink': '#362d33',
      '--ink-secondary': '#574b52',
      '--ink-muted': '#7d6f76',
      '--accent': '#8f4d5b',
      '--accent-hover': '#783e4b',
      '--accent-fg': '#fffbfb',
      '--bubble-in': '#ffffff',
      '--bubble-in-border': '#e4dad8',
      '--bubble-out': '#8f4d5b',
      '--bubble-out-ink': '#fffafa',
      '--check-bubble-sent': 'rgba(255, 250, 250, 0.7)',
      '--check-bubble-delivered': 'rgba(255, 250, 250, 0.94)',
      '--check-bubble-read': '#9cd9c7',
    },
    dark: {
      '--bg-canvas': '#131014',
      '--bg-panel': '#1b171d',
      '--bg-elevated': '#231e26',
      '--bg-soft': '#2b242e',
      '--bg-hover': '#342c38',
      '--bg-selected': '#3a2832',
      '--bg-chat': '#161318',
      '--border': '#322935',
      '--border-strong': '#4a3d4e',
      '--ink': '#f2e8eb',
      '--ink-secondary': '#cfc1c6',
      '--ink-muted': '#9c8c93',
      '--accent': '#e096a0',
      '--accent-hover': '#ebaab3',
      '--accent-fg': '#171115',
      '--bubble-in': '#221d24',
      '--bubble-in-border': '#382e3b',
      '--bubble-out': '#753c4a',
      '--bubble-out-ink': '#fdf4f6',
      '--check-bubble-sent': 'rgba(253, 244, 246, 0.7)',
      '--check-bubble-delivered': 'rgba(253, 244, 246, 0.94)',
      '--check-bubble-read': '#85d4bf',
    },
  },
  {
    value: 'sunset-horizon',
    label: 'Sunset',
    swatch: 'linear-gradient(135deg, #9c5b49 50%, #e0b7a4 50%)',
    light: {
      '--bg-canvas': '#f4f0ed',
      '--bg-panel': '#fdfcfb',
      '--bg-elevated': '#f8f5f2',
      '--bg-soft': '#eee8e3',
      '--bg-hover': '#e6ded7',
      '--bg-selected': '#efe5de',
      '--bg-chat': '#f9f6f3',
      '--border': '#e4dcd5',
      '--border-strong': '#cdc2b8',
      '--ink': '#332b28',
      '--ink-secondary': '#574b46',
      '--ink-muted': '#7d706a',
      '--accent': '#945443',
      '--accent-hover': '#7c4536',
      '--accent-fg': '#fffcfa',
      '--bubble-in': '#ffffff',
      '--bubble-in-border': '#e5ddd6',
      '--bubble-out': '#945443',
      '--bubble-out-ink': '#fffbf8',
      '--check-bubble-sent': 'rgba(255, 251, 248, 0.7)',
      '--check-bubble-delivered': 'rgba(255, 251, 248, 0.94)',
      '--check-bubble-read': '#f3d0b0',
    },
    dark: {
      '--bg-canvas': '#1b1517',
      '--bg-panel': '#251e21',
      '--bg-elevated': '#2e2529',
      '--bg-soft': '#372c31',
      '--bg-hover': '#42353b',
      '--bg-selected': '#453133',
      '--bg-chat': '#20191c',
      '--border': '#41353a',
      '--border-strong': '#5a4a50',
      '--ink': '#f2eae6',
      '--ink-secondary': '#d4c6bf',
      '--ink-muted': '#a3938b',
      '--accent': '#e5947a',
      '--accent-hover': '#efa992',
      '--accent-fg': '#1b1517',
      '--bubble-in': '#2f262a',
      '--bubble-in-border': '#45383e',
      '--bubble-out': '#8c4534',
      '--bubble-out-ink': '#fff7f4',
      '--check-bubble-sent': 'rgba(255, 247, 244, 0.7)',
      '--check-bubble-delivered': 'rgba(255, 247, 244, 0.94)',
      '--check-bubble-read': '#f5c093',
    },
  },
  {
    value: 'clean-slate',
    label: 'Nord Slate',
    swatch: 'linear-gradient(135deg, #4b6584 50%, #b7c6d8 50%)',
    light: {
      '--bg-canvas': '#eef1f5',
      '--bg-panel': '#fcfdfe',
      '--bg-elevated': '#f5f7fa',
      '--bg-soft': '#e7ecf2',
      '--bg-hover': '#dde4ec',
      '--bg-selected': '#e4ebf3',
      '--bg-chat': '#f4f6f9',
      '--border': '#dae1ea',
      '--border-strong': '#bec9d6',
      '--ink': '#232e3d',
      '--ink-secondary': '#455468',
      '--ink-muted': '#6c7b8f',
      '--accent': '#4a6482',
      '--accent-hover': '#3c526b',
      '--accent-fg': '#fbfdff',
      '--bubble-in': '#ffffff',
      '--bubble-in-border': '#dce3ec',
      '--bubble-out': '#4a6482',
      '--bubble-out-ink': '#f7faff',
      '--check-bubble-sent': 'rgba(247, 250, 255, 0.7)',
      '--check-bubble-delivered': 'rgba(247, 250, 255, 0.94)',
      '--check-bubble-read': '#b2dce8',
    },
    dark: {
      '--bg-canvas': '#10151f',
      '--bg-panel': '#171f2c',
      '--bg-elevated': '#1e2838',
      '--bg-soft': '#243043',
      '--bg-hover': '#2c3b52',
      '--bg-selected': '#273852',
      '--bg-chat': '#131924',
      '--border': '#2b384d',
      '--border-strong': '#3f516e',
      '--ink': '#e5ebf2',
      '--ink-secondary': '#c2cddb',
      '--ink-muted': '#8d9db3',
      '--accent': '#88b0d4',
      '--accent-hover': '#a2c3e0',
      '--accent-fg': '#10151f',
      '--bubble-in': '#1e2838',
      '--bubble-in-border': '#31415a',
      '--bubble-out': '#354f6e',
      '--bubble-out-ink': '#f3f7fc',
      '--check-bubble-sent': 'rgba(243, 247, 252, 0.7)',
      '--check-bubble-delivered': 'rgba(243, 247, 252, 0.94)',
      '--check-bubble-read': '#8ed3e8',
    },
  },
];

export const VALID_THEME_ACCENTS = new Set<ThemeAccent>(THEME_ACCENT_PRESETS.map((p) => p.value));

const MANAGED_CSS_VARS: ReadonlyArray<keyof ThemeTokenSet> = [
  '--bg-canvas',
  '--bg-panel',
  '--bg-elevated',
  '--bg-soft',
  '--bg-hover',
  '--bg-selected',
  '--bg-chat',
  '--border',
  '--border-strong',
  '--ink',
  '--ink-secondary',
  '--ink-muted',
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
];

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

export function buildAccentTokens(accent: ThemeAccent, isDark: boolean): ThemeTokenSet | null {
  const preset = THEME_ACCENT_PRESETS.find((p) => p.value === accent);
  if (!preset || preset.value === 'default') return null;
  return isDark ? (preset.dark ?? null) : (preset.light ?? null);
}

let themeTransitionTimer: number | null = null;

export function triggerThemeCrossfade(): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-theme-transition', 'true');
  if (themeTransitionTimer !== null) window.clearTimeout(themeTransitionTimer);
  themeTransitionTimer = window.setTimeout(() => {
    root.removeAttribute('data-theme-transition');
    themeTransitionTimer = null;
  }, 260);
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
  for (const key of MANAGED_CSS_VARS) {
    root.style.setProperty(key, tokens[key]);
  }
}
