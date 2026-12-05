/**
 * The look of the overlay.
 *
 * Everything the layer paints comes from here, so a recording can carry someone else's colours
 * without a fork. Two themes ship, and the second one exists to prove the first is not hard-coded.
 */

export interface Theme {
  /** Font stack for every piece of overlay text. */
  fontFamily: string;
  /** Step badge, cursor and spotlight frame. */
  accent: string;
  /** Text drawn on top of `accent`. */
  onAccent: string;
  /** Background of the subtitle. May be translucent; the page shows through. */
  surface: string;
  /** Background of the title card. Opaque, because the card covers the application. */
  cardSurface: string;
  /** Title on the card. Follows `text` unless set on its own. */
  cardText: string;
  /** The card's second line. Follows `muted` unless set on its own. */
  cardMuted: string;
  /** The mark above the title. Follows `accent` unless set on its own. */
  cardAccent: string;
  /** Subtitle and title-card text. Title-card text follows this unless `cardText` is set. */
  text: string;
  /** The quieter line. The card's second line follows this unless `cardMuted` is set. */
  muted: string;
  /** What covers the page outside a spotlight. */
  dim: string;
  /**
   * Where the subtitle sits. `top` by default: on a dashboard the bottom is exactly where new rows
   * appear, so a subtitle down there covers what it points at.
   */
  captionPosition: 'top' | 'bottom';
  /** Distance in pixels from that edge. */
  captionOffset: number;
  captionFontSize: number;
  /** CSS length, so `78%` and `900px` both work. */
  captionMaxWidth: string;
  /** Corner radius for the subtitle and the spotlight frame. */
  radius: number;
  /** Draw the step number in front of the subtitle. */
  badge: boolean;
}

export const defaultTheme: Theme = {
  fontFamily:
    '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
  accent: '#38bdf8',
  onAccent: '#0f172a',
  surface: 'rgba(15, 23, 42, 0.94)',
  cardSurface: '#0f172a',
  cardText: '#f8fafc',
  cardMuted: '#94a3b8',
  cardAccent: '#38bdf8',
  text: '#f8fafc',
  muted: '#94a3b8',
  dim: 'rgba(15, 23, 42, 0.28)',
  captionPosition: 'top',
  captionOffset: 64,
  captionFontSize: 21,
  captionMaxWidth: '78%',
  radius: 12,
  badge: true,
};

/**
 * For applications that are light themselves, where a dark subtitle block reads as a foreign object.
 * The dim stays light-grey rather than dark, so a spotlight on a white page still lifts.
 */
export const lightTheme: Theme = {
  ...defaultTheme,
  accent: '#2563eb',
  onAccent: '#ffffff',
  surface: 'rgba(255, 255, 255, 0.96)',
  cardSurface: '#ffffff',
  cardText: '#0f172a',
  cardMuted: '#64748b',
  cardAccent: '#2563eb',
  text: '#0f172a',
  muted: '#64748b',
  dim: 'rgba(15, 23, 42, 0.18)',
};

export const themes = { dark: defaultTheme, light: lightTheme } as const;

export type ThemeName = keyof typeof themes;

/** A theme by name, or overrides on top of one, or both. */
export type ThemeInput = ThemeName | (Partial<Theme> & { base?: ThemeName });

function withCardColours(merged: Theme, specified: Partial<Theme>): Theme {
  // A card colour that was not set follows the piece it belongs with, so changing `text`
  // recolors the title unless `cardText` says otherwise. Same for the second line and the mark.
  return {
    ...merged,
    cardText: specified.cardText ?? merged.text,
    cardMuted: specified.cardMuted ?? merged.muted,
    cardAccent: specified.cardAccent ?? merged.accent,
  };
}

export function resolveTheme(theme?: ThemeInput): Theme {
  if (theme === undefined) return withCardColours({ ...defaultTheme }, {});
  if (typeof theme === 'string') return withCardColours({ ...themes[theme] }, {});
  const { base, ...overrides } = theme;
  return withCardColours({ ...themes[base ?? 'dark'], ...overrides }, overrides);
}
