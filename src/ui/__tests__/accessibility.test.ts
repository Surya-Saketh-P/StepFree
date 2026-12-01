import { describe, expect, it } from 'vitest';
import { COLORS, TOUCH_TARGET, TYPOGRAPHY } from '@/ui/theme';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return [r, g, b];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((channel) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrastRatio(fg: string, bg: string): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const light = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return (light + 0.05) / (dark + 0.05);
}

describe('design system contrast and accessibility tokens', () => {
  it('meets >= 4.5:1 WCAG AA contrast for all text and status token pairs', () => {
    const pairs: [string, string, string][] = [
      ['primary text on background', COLORS.text, COLORS.background],
      ['primary text on surface', COLORS.text, COLORS.surface],
      ['secondary text on background', COLORS.textSecondary, COLORS.background],
      ['secondary text on surface', COLORS.textSecondary, COLORS.surface],
      ['muted text on background', COLORS.muted, COLORS.background],
      ['muted text on surface', COLORS.muted, COLORS.surface],
      ['white text on primary button', COLORS.white, COLORS.primary],
      ['white text on accent button', COLORS.white, COLORS.accent],
      ['white text on out/danger button', COLORS.white, COLORS.out],
      ['inService on inServiceBg', COLORS.inService, COLORS.inServiceBg],
      ['out on outBg', COLORS.out, COLORS.outBg],
      ['unverified on unverifiedBg', COLORS.unverified, COLORS.unverifiedBg],
      ['primary text on accentBg', COLORS.primary, COLORS.accentBg],
    ];

    for (const [name, fg, bg] of pairs) {
      const ratio = contrastRatio(fg, bg);
      expect(ratio, `${name} (${fg} on ${bg}) contrast=${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(
        4.5,
      );
    }
  });

  it('enforces minimum 16sp body typography and 48dp+ touch targets', () => {
    expect(TYPOGRAPHY.bodyMin).toBeGreaterThanOrEqual(16);
    expect(TOUCH_TARGET.min).toBeGreaterThanOrEqual(48);
    expect(TOUCH_TARGET.oversized).toBeGreaterThan(TOUCH_TARGET.min);
  });
});
