import type { ThemeName, ThemeStyle } from './engine/types';

/** Pre-paint mirror of the chosen theme. The engine's stored settings arrive
    asynchronously (a file read over the JUCE bridge in the host), so the boot
    script in ui/index.html reads these keys synchronously to stamp data-theme
    and data-style before the first frame — unless the engine baked the stored
    theme into its initialisation data, which wins (a plugin's web view on
    Linux starts every launch with empty storage). That script hardcodes the same keys —
    keep them in step. Deliberately not routed through EngineBridge: which
    colours to paint is a view concern, and the bridge must not grow an API for
    it. */
const THEME_KEY = 'plectrify.theme';
const STYLE_KEY = 'plectrify.themeStyle';

/** The four themes the Settings panel offers, as the two settings they are. */
export const THEME_CHOICES: readonly {
  value: string;
  label: string;
  theme: ThemeName;
  style: ThemeStyle;
}[] = [
  { value: 'classic-dark', label: 'Classic dark', theme: 'dark', style: 'classic' },
  { value: 'classic-light', label: 'Classic light', theme: 'light', style: 'classic' },
  { value: 'modern-dark', label: 'Modern dark', theme: 'dark', style: 'modern' },
  { value: 'modern-light', label: 'Modern light', theme: 'light', style: 'modern' },
];

/** The theme the boot script already painted with, so the app's initial state
    matches the DOM. Without this, subscribeAppSettings' synchronous first emit
    (which carries the defaults, not the stored settings) would flip an
    already-light page to dark and back again on every launch. */
export function bootTheme(): { theme: ThemeName; themeStyle: ThemeStyle } {
  // The boot script's own decision: the engine's baked-in value when there is
  // one, else the mirror. Read back from <html> so the two cannot disagree.
  const root = document.documentElement;
  return {
    theme: root.dataset.theme === 'light' ? 'light' : 'dark',
    themeStyle: root.dataset.style === 'classic' ? 'classic' : 'modern',
  };
}

/** Paint the theme and keep the boot mirror in step. */
export function applyTheme(theme: ThemeName, style: ThemeStyle): void {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.dataset.style = style;
  // Chromium keys the canvas, native scrollbars and form controls off
  // color-scheme — the parts our own CSS can't reach.
  root.style.colorScheme = theme;
  try {
    localStorage.setItem(THEME_KEY, theme);
    localStorage.setItem(STYLE_KEY, style);
  } catch {
    // Storage can be unavailable; the theme still applies for this session and
    // the next launch simply starts from the default until settings load.
  }
}
