/**
 * Curated dual-mode (Light + Dark) web theme presets adapted & WCAG-optimized for NEXUS 2.0
 * from tweakcn (jnsahaj/tweakcn), Catppuccin (catppuccin/catppuccin), Rosé Pine (rose-pine-theme),
 * and daisyUI Nord.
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
  source: string;
  swatch: string;
  light?: ThemeTokenSet;
  dark?: ThemeTokenSet;
}

export const THEME_ACCENT_PRESETS: ThemeAccentPreset[] = [
  {
    value: 'default',
    label: 'Стандарт',
    source: 'NEXUS Swiss',
    swatch: 'linear-gradient(135deg, #161719 50%, #e5e5de 50%)',
  },
  {
    value: 'catppuccin',
    label: 'Catppuccin',
    source: 'catppuccin · tweakcn',
    swatch: 'linear-gradient(135deg, #8839ef 50%, #cba6f7 50%)',
    light: {
      '--bg-canvas': '#e6e9ef',
      '--bg-panel': '#ffffff',
      '--bg-elevated': '#f5f7fb',
      '--bg-soft': '#dce0e8',
      '--bg-hover': '#d2d7e2',
      '--bg-selected': '#e4dcf7',
      '--bg-chat': '#eff1f5',
      '--border': '#ccd0da',
      '--border-strong': '#aeb4c4',
      '--ink': '#363952',
      '--ink-secondary': '#4c4f69',
      '--ink-muted': '#6c6f85',
      '--accent': '#7c2ae8',
      '--accent-hover': '#6720c9',
      '--accent-fg': '#ffffff',
      '--bubble-in': '#ffffff',
      '--bubble-in-border': '#cfd4e0',
      '--bubble-out': '#7c2ae8',
      '--bubble-out-ink': '#ffffff',
      '--check-bubble-sent': 'rgba(255, 255, 255, 0.72)',
      '--check-bubble-delivered': 'rgba(255, 255, 255, 0.94)',
      '--check-bubble-read': '#b9f3fc',
    },
    dark: {
      '--bg-canvas': '#11111b',
      '--bg-panel': '#1e1e2e',
      '--bg-elevated': '#242538',
      '--bg-soft': '#292c3c',
      '--bg-hover': '#313244',
      '--bg-selected': '#332b4d',
      '--bg-chat': '#181825',
      '--border': '#313244',
      '--border-strong': '#45475a',
      '--ink': '#cdd6f4',
      '--ink-secondary': '#bac2de',
      '--ink-muted': '#9399b2',
      '--accent': '#cba6f7',
      '--accent-hover': '#d8b9fb',
      '--accent-fg': '#181825',
      '--bubble-in': '#232436',
      '--bubble-in-border': '#35374d',
      '--bubble-out': '#6d35c9',
      '--bubble-out-ink': '#f5f0ff',
      '--check-bubble-sent': 'rgba(245, 240, 255, 0.72)',
      '--check-bubble-delivered': 'rgba(245, 240, 255, 0.94)',
      '--check-bubble-read': '#89dceb',
    },
  },
  {
    value: 'rose-pine',
    label: 'Rosé Pine',
    source: 'rose-pine-theme',
    swatch: 'linear-gradient(135deg, #286983 50%, #ea9a97 50%)',
    light: {
      '--bg-canvas': '#f2e9e1',
      '--bg-panel': '#fffaf3',
      '--bg-elevated': '#fbf5ee',
      '--bg-soft': '#eee4da',
      '--bg-hover': '#e5d9ce',
      '--bg-selected': '#e4ecee',
      '--bg-chat': '#faf4ed',
      '--border': '#dfdad9',
      '--border-strong': '#c4bcbc',
      '--ink': '#454063',
      '--ink-secondary': '#575279',
      '--ink-muted': '#797593',
      '--accent': '#286983',
      '--accent-hover': '#1f5469',
      '--accent-fg': '#fffaf3',
      '--bubble-in': '#fffaf3',
      '--bubble-in-border': '#e2d8cf',
      '--bubble-out': '#286983',
      '--bubble-out-ink': '#fffaf3',
      '--check-bubble-sent': 'rgba(255, 250, 243, 0.72)',
      '--check-bubble-delivered': 'rgba(255, 250, 243, 0.94)',
      '--check-bubble-read': '#9ccfd8',
    },
    dark: {
      '--bg-canvas': '#191724',
      '--bg-panel': '#232136',
      '--bg-elevated': '#2a273f',
      '--bg-soft': '#312e49',
      '--bg-hover': '#393552',
      '--bg-selected': '#34304d',
      '--bg-chat': '#1f1d2e',
      '--border': '#393552',
      '--border-strong': '#524c70',
      '--ink': '#e0def4',
      '--ink-secondary': '#c4c0dc',
      '--ink-muted': '#908caa',
      '--accent': '#c4a7e7',
      '--accent-hover': '#d5bef0',
      '--accent-fg': '#191724',
      '--bubble-in': '#2a273f',
      '--bubble-in-border': '#3f3a59',
      '--bubble-out': '#2f6f8a',
      '--bubble-out-ink': '#f4f8fa',
      '--check-bubble-sent': 'rgba(244, 248, 250, 0.7)',
      '--check-bubble-delivered': 'rgba(244, 248, 250, 0.94)',
      '--check-bubble-read': '#ea9a97',
    },
  },
  {
    value: 'ocean-breeze',
    label: 'Ocean Breeze',
    source: 'tweakcn',
    swatch: 'linear-gradient(135deg, #059669 50%, #38bdf8 50%)',
    light: {
      '--bg-canvas': '#e2f1fc',
      '--bg-panel': '#ffffff',
      '--bg-elevated': '#f4faff',
      '--bg-soft': '#e0f2fe',
      '--bg-hover': '#cfe9fb',
      '--bg-selected': '#d6f5e7',
      '--bg-chat': '#f0f8ff',
      '--border': '#cde0ee',
      '--border-strong': '#a5c4db',
      '--ink': '#1e293b',
      '--ink-secondary': '#374151',
      '--ink-muted': '#5b6778',
      '--accent': '#047857',
      '--accent-hover': '#065f46',
      '--accent-fg': '#ffffff',
      '--bubble-in': '#ffffff',
      '--bubble-in-border': '#d2e4f2',
      '--bubble-out': '#047857',
      '--bubble-out-ink': '#f4fdf9',
      '--check-bubble-sent': 'rgba(244, 253, 249, 0.72)',
      '--check-bubble-delivered': 'rgba(244, 253, 249, 0.94)',
      '--check-bubble-read': '#a7f3d0',
    },
    dark: {
      '--bg-canvas': '#0b1220',
      '--bg-panel': '#131d31',
      '--bg-elevated': '#19263e',
      '--bg-soft': '#1e2e49',
      '--bg-hover': '#263959',
      '--bg-selected': '#19383c',
      '--bg-chat': '#0f172a',
      '--border': '#293a54',
      '--border-strong': '#3c5273',
      '--ink': '#e2e8f0',
      '--ink-secondary': '#cbd5e1',
      '--ink-muted': '#8b9bb2',
      '--accent': '#34d399',
      '--accent-hover': '#6ee7b7',
      '--accent-fg': '#0b1220',
      '--bubble-in': '#1b2840',
      '--bubble-in-border': '#2d4060',
      '--bubble-out': '#066d50',
      '--bubble-out-ink': '#ecfdf5',
      '--check-bubble-sent': 'rgba(236, 253, 245, 0.7)',
      '--check-bubble-delivered': 'rgba(236, 253, 245, 0.94)',
      '--check-bubble-read': '#7dd3fc',
    },
  },
  {
    value: 'sage-garden',
    label: 'Sage Garden',
    source: 'tweakcn',
    swatch: 'linear-gradient(135deg, #4f6d59 50%, #ced4bf 50%)',
    light: {
      '--bg-canvas': '#eeede7',
      '--bg-panel': '#fcfcf9',
      '--bg-elevated': '#f5f4ef',
      '--bg-soft': '#e7e7de',
      '--bg-hover': '#dce0d4',
      '--bg-selected': '#dfe7dd',
      '--bg-chat': '#f6f6f0',
      '--border': '#dadcd2',
      '--border-strong': '#b9c0b2',
      '--ink': '#1a1f2e',
      '--ink-secondary': '#3b4450',
      '--ink-muted': '#636d78',
      '--accent': '#476351',
      '--accent-hover': '#385041',
      '--accent-fg': '#ffffff',
      '--bubble-in': '#ffffff',
      '--bubble-in-border': '#dcded5',
      '--bubble-out': '#476351',
      '--bubble-out-ink': '#f7faf7',
      '--check-bubble-sent': 'rgba(247, 250, 247, 0.72)',
      '--check-bubble-delivered': 'rgba(247, 250, 247, 0.94)',
      '--check-bubble-read': '#c7e3cd',
    },
    dark: {
      '--bg-canvas': '#0b0e0c',
      '--bg-panel': '#121714',
      '--bg-elevated': '#181f1b',
      '--bg-soft': '#1f2823',
      '--bg-hover': '#27332c',
      '--bg-selected': '#24332a',
      '--bg-chat': '#0f1311',
      '--border': '#28332c',
      '--border-strong': '#3c4d42',
      '--ink': '#eef2ee',
      '--ink-secondary': '#c6cfc7',
      '--ink-muted': '#8f9b91',
      '--accent': '#8eb099',
      '--accent-hover': '#a7c4b0',
      '--accent-fg': '#0b0e0c',
      '--bubble-in': '#1a211d',
      '--bubble-in-border': '#2b3830',
      '--bubble-out': '#3c5746',
      '--bubble-out-ink': '#f2f7f3',
      '--check-bubble-sent': 'rgba(242, 247, 243, 0.7)',
      '--check-bubble-delivered': 'rgba(242, 247, 243, 0.94)',
      '--check-bubble-read': '#a7d7b8',
    },
  },
  {
    value: 'amethyst-haze',
    label: 'Amethyst',
    source: 'tweakcn',
    swatch: 'linear-gradient(135deg, #6d5b97 50%, #e6a5b8 50%)',
    light: {
      '--bg-canvas': '#efecf4',
      '--bg-panel': '#ffffff',
      '--bg-elevated': '#f7f5fb',
      '--bg-soft': '#e5e0ee',
      '--bg-hover': '#dbd4e8',
      '--bg-selected': '#e4dcf0',
      '--bg-chat': '#f8f7fa',
      '--border': '#d4cee0',
      '--border-strong': '#b6acc9',
      '--ink': '#323045',
      '--ink-secondary': '#4b4861',
      '--ink-muted': '#6c6882',
      '--accent': '#685591',
      '--accent-hover': '#56457a',
      '--accent-fg': '#ffffff',
      '--bubble-in': '#ffffff',
      '--bubble-in-border': '#d8d2e3',
      '--bubble-out': '#685591',
      '--bubble-out-ink': '#faf8ff',
      '--check-bubble-sent': 'rgba(250, 248, 255, 0.72)',
      '--check-bubble-delivered': 'rgba(250, 248, 255, 0.94)',
      '--check-bubble-read': '#f2b8c6',
    },
    dark: {
      '--bg-canvas': '#14121c',
      '--bg-panel': '#1d1a29',
      '--bg-elevated': '#242033',
      '--bg-soft': '#2b263d',
      '--bg-hover': '#342e4a',
      '--bg-selected': '#362d4b',
      '--bg-chat': '#181522',
      '--border': '#322d44',
      '--border-strong': '#494263',
      '--ink': '#e5e1f2',
      '--ink-secondary': '#c5bfd8',
      '--ink-muted': '#968fa9',
      '--accent': '#b49fd6',
      '--accent-hover': '#c8b6e6',
      '--accent-fg': '#14121c',
      '--bubble-in': '#242033',
      '--bubble-in-border': '#38324e',
      '--bubble-out': '#5d4a87',
      '--bubble-out-ink': '#f6f3fc',
      '--check-bubble-sent': 'rgba(246, 243, 252, 0.7)',
      '--check-bubble-delivered': 'rgba(246, 243, 252, 0.94)',
      '--check-bubble-read': '#f2b8c6',
    },
  },
  {
    value: 'sunset-horizon',
    label: 'Sunset',
    source: 'tweakcn',
    swatch: 'linear-gradient(135deg, #c2410c 50%, #feb47b 50%)',
    light: {
      '--bg-canvas': '#fceee7',
      '--bg-panel': '#ffffff',
      '--bg-elevated': '#fff6f1',
      '--bg-soft': '#fae6dc',
      '--bg-hover': '#f5dad0',
      '--bg-selected': '#fce1d5',
      '--bg-chat': '#fff9f5',
      '--border': '#f0d4c8',
      '--border-strong': '#d9b3a3',
      '--ink': '#362c2e',
      '--ink-secondary': '#544649',
      '--ink-muted': '#786966',
      '--accent': '#c2410c',
      '--accent-hover': '#9a3412',
      '--accent-fg': '#ffffff',
      '--bubble-in': '#ffffff',
      '--bubble-in-border': '#f0d6cb',
      '--bubble-out': '#c2410c',
      '--bubble-out-ink': '#fffaf7',
      '--check-bubble-sent': 'rgba(255, 250, 247, 0.72)',
      '--check-bubble-delivered': 'rgba(255, 250, 247, 0.94)',
      '--check-bubble-read': '#fed7aa',
    },
    dark: {
      '--bg-canvas': '#1e161a',
      '--bg-panel': '#2a2024',
      '--bg-elevated': '#33282d',
      '--bg-soft': '#3c2f35',
      '--bg-hover': '#483940',
      '--bg-selected': '#4a3335',
      '--bg-chat': '#231a1e',
      '--border': '#46383f',
      '--border-strong': '#604d56',
      '--ink': '#f2e9e4',
      '--ink-secondary': '#d9cac2',
      '--ink-muted': '#a8968e',
      '--accent': '#fb8c6f',
      '--accent-hover': '#fca58d',
      '--accent-fg': '#1e161a',
      '--bubble-in': '#34292e',
      '--bubble-in-border': '#4b3c43',
      '--bubble-out': '#b03d1f',
      '--bubble-out-ink': '#fff7f4',
      '--check-bubble-sent': 'rgba(255, 247, 244, 0.7)',
      '--check-bubble-delivered': 'rgba(255, 247, 244, 0.94)',
      '--check-bubble-read': '#feb47b',
    },
  },
  {
    value: 'warm-sand',
    label: 'Warm Sand',
    source: 'tweakcn · Claude',
    swatch: 'linear-gradient(135deg, #b55434 50%, #e9e6dc 50%)',
    light: {
      '--bg-canvas': '#f0ede4',
      '--bg-panel': '#fdfcf9',
      '--bg-elevated': '#f7f5ee',
      '--bg-soft': '#e9e6dc',
      '--bg-hover': '#dfdbd0',
      '--bg-selected': '#ece4d8',
      '--bg-chat': '#faf9f5',
      '--border': '#dad7ce',
      '--border-strong': '#bdb9ad',
      '--ink': '#26231a',
      '--ink-secondary': '#4b473a',
      '--ink-muted': '#767367',
      '--accent': '#ad4e2e',
      '--accent-hover': '#8f3f24',
      '--accent-fg': '#ffffff',
      '--bubble-in': '#ffffff',
      '--bubble-in-border': '#dcd8ce',
      '--bubble-out': '#ad4e2e',
      '--bubble-out-ink': '#fffaf6',
      '--check-bubble-sent': 'rgba(255, 250, 246, 0.72)',
      '--check-bubble-delivered': 'rgba(255, 250, 246, 0.94)',
      '--check-bubble-read': '#fde68a',
    },
    dark: {
      '--bg-canvas': '#181715',
      '--bg-panel': '#22211e',
      '--bg-elevated': '#2a2926',
      '--bg-soft': '#32312d',
      '--bg-hover': '#3c3a35',
      '--bg-selected': '#3f352d',
      '--bg-chat': '#1c1b19',
      '--border': '#3b3934',
      '--border-strong': '#545149',
      '--ink': '#f2efe6',
      '--ink-secondary': '#cbc7bc',
      '--ink-muted': '#9a968b',
      '--accent': '#e08463',
      '--accent-hover': '#eb9b7e',
      '--accent-fg': '#181715',
      '--bubble-in': '#292825',
      '--bubble-in-border': '#3e3c37',
      '--bubble-out': '#9c4528',
      '--bubble-out-ink': '#fff8f3',
      '--check-bubble-sent': 'rgba(255, 248, 243, 0.7)',
      '--check-bubble-delivered': 'rgba(255, 248, 243, 0.94)',
      '--check-bubble-read': '#fcd34d',
    },
  },
  {
    value: 'clean-slate',
    label: 'Nord Slate',
    source: 'tweakcn · daisyUI',
    swatch: 'linear-gradient(135deg, #4f46e5 50%, #94a3b8 50%)',
    light: {
      '--bg-canvas': '#edf1f7',
      '--bg-panel': '#ffffff',
      '--bg-elevated': '#f6f8fc',
      '--bg-soft': '#e5eaf2',
      '--bg-hover': '#d9e1ed',
      '--bg-selected': '#e0e7ff',
      '--bg-chat': '#f8fafc',
      '--border': '#d1d8e3',
      '--border-strong': '#aeb9cb',
      '--ink': '#1e293b',
      '--ink-secondary': '#3b4a62',
      '--ink-muted': '#64748b',
      '--accent': '#4f46e5',
      '--accent-hover': '#4338ca',
      '--accent-fg': '#ffffff',
      '--bubble-in': '#ffffff',
      '--bubble-in-border': '#d5dde8',
      '--bubble-out': '#4f46e5',
      '--bubble-out-ink': '#f8faff',
      '--check-bubble-sent': 'rgba(248, 250, 255, 0.72)',
      '--check-bubble-delivered': 'rgba(248, 250, 255, 0.94)',
      '--check-bubble-read': '#a5f3fc',
    },
    dark: {
      '--bg-canvas': '#0b1120',
      '--bg-panel': '#131c31',
      '--bg-elevated': '#19243d',
      '--bg-soft': '#1f2d4a',
      '--bg-hover': '#273859',
      '--bg-selected': '#263159',
      '--bg-chat': '#0f172a',
      '--border': '#293754',
      '--border-strong': '#3e5075',
      '--ink': '#e2e8f0',
      '--ink-secondary': '#cbd5e1',
      '--ink-muted': '#94a3b8',
      '--accent': '#818cf8',
      '--accent-hover': '#a5b4fc',
      '--accent-fg': '#0b1120',
      '--bubble-in': '#1b2640',
      '--bubble-in-border': '#2f3f63',
      '--bubble-out': '#4338ca',
      '--bubble-out-ink': '#f4f6ff',
      '--check-bubble-sent': 'rgba(244, 246, 255, 0.7)',
      '--check-bubble-delivered': 'rgba(244, 246, 255, 0.94)',
      '--check-bubble-read': '#7dd3fc',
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
