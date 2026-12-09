import { describe, expect, it } from 'vitest';
import { buildAccentTokens, contrastRatio, THEME_ACCENT_PRESETS } from './horizonThemes';

describe('curated dual-mode web themes (tweakcn / Catppuccin / Rose Pine / Nord)', () => {
  it('exposes Standard plus 8 curated color themes', () => {
    const colorPresets = THEME_ACCENT_PRESETS.filter((p) => p.value !== 'default');
    expect(colorPresets).toHaveLength(8);
  });

  it('returns null for default monochrome theme', () => {
    expect(buildAccentTokens('default', false)).toBeNull();
    expect(buildAccentTokens('default', true)).toBeNull();
  });

  it('guarantees WCAG AA >= 4.5:1 text contrast on surfaces, accents, and outgoing bubbles in both Light and Dark modes', () => {
    for (const preset of THEME_ACCENT_PRESETS) {
      if (preset.value === 'default') continue;
      for (const isDark of [false, true]) {
        const tokens = buildAccentTokens(preset.value, isDark);
        expect(tokens).not.toBeNull();
        const mode = isDark ? 'dark' : 'light';
        expect(contrastRatio(tokens!['--ink'], tokens!['--bg-panel']), `${preset.value} ink/panel (${mode})`).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(tokens!['--bubble-out-ink'], tokens!['--bubble-out']), `${preset.value} bubble (${mode})`).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(tokens!['--accent-fg'], tokens!['--accent']), `${preset.value} accent (${mode})`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
