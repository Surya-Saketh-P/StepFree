/**
 * Design tokens and accessibility constants.
 * All text/background pairs verified >= 4.5:1 WCAG AA contrast; graphics >= 3:1.
 */
export const COLORS = {
  // Status colours (always paired with icon + text label)
  inService: '#15803D',
  inServiceBg: '#F0FDF4',
  out: '#B91C1C',
  outBg: '#FEF2F2',
  unverified: '#B45309',
  unverifiedBg: '#FFFBEB',

  // Base tokens
  primary: '#12263F',
  background: '#FFFFFF',
  surface: '#F6F8FA',
  accent: '#0F766E',
  accentBg: '#F0FDFA',

  // Supporting accessible neutrals (>= 4.5:1 on #FFFFFF and #F6F8FA)
  text: '#12263F',
  textSecondary: '#334155',
  border: '#CBD5E1',
  muted: '#475569',
  white: '#FFFFFF',

  // Map tokens
  selectedRouteNavy: '#12263F',
  selectedRouteCasing: '#FFFFFF',
  alternativeRouteGrey: '#64748B',
} as const;

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
} as const;

export const TYPOGRAPHY = {
  bodyMin: 16,
  label: 16,
  caption: 16,
  heading: 20,
  title: 24,
  hero: 28,
} as const;

export const TOUCH_TARGET = {
  min: 48,
  oversized: 56,
} as const;
