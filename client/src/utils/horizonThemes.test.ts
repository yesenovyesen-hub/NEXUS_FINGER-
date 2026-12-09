import { describe, expect, it } from 'vitest';
import { buildAccentTokens, contrastRatio, THEME_ACCENT_PRESETS } from './horizonThemes';

describe('horizonThemes dual-mode palette engine', () => {
  it('exposes Standard plus 8 color themes', () => {
    const colorPresets = THEME_ACCENT_PRESETS.filter((p) => p.value !== 'default');
    expect(colorPresets).toHaveLength(8);
  });

  it('returns null for default monochrome theme', () => {
    expect(buildAccentTokens('default', false)).toBeNull();
    expect(buildAccentTokens('default', true)).toBeNull();
  });

  it('guarantees WCAG AA >= 4.5:1 text contrast on outgoing bubbles in both Light and Dark modes', () => {
    for (const preset of THEME_ACCENT_PRESETS) {
      if (preset.value === 'default') continue;
      for (const isDark of [false, true]) {
        const tokens = buildAccentTokens(preset.value, isDark);
        expect(tokens).not.toBeNull();
        const ratio = contrastRatio(tokens!['--bubble-out-ink'], tokens!['--bubble-out']);
        expect(ratio, `${preset.value} (${isDark ? 'dark' : 'light'})`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
