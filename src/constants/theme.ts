/**
 * App colors and sizes. The palette follows the Jellyfin web look:
 * dark gray backgrounds with the Jellyfin blue accent.
 */
export const Colors = {
  background: '#101216',
  surface: '#1B1D22',
  elevated: '#24272E',
  border: '#2E323B',
  text: '#FFFFFF',
  textSecondary: '#A9B0BC',
  textMuted: '#6E7684',
  accent: '#00A4DC',
  danger: '#E5484D',
  success: '#3DD68C',
} as const;

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export const Radius = {
  sm: 6,
  md: 10,
  lg: 16,
  pill: 999,
} as const;

export const FontSize = {
  xs: 12,
  sm: 14,
  md: 16,
  lg: 20,
  xl: 26,
  xxl: 32,
} as const;
