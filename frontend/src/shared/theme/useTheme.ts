import { useColorScheme } from 'react-native';

import { type ThemeColors, type ThemeName, colors } from './colors';
import { blur, breakpoints, duration, iconSizes, radii, spacing, touch } from './layout';
import { type ThemeMode, useThemeMode } from './themeMode';
import { typography } from './typography';

export interface Theme {
  name: ThemeName;
  colors: ThemeColors;
  typography: typeof typography;
  radii: typeof radii;
  spacing: typeof spacing;
  touch: typeof touch;
  iconSizes: typeof iconSizes;
  breakpoints: typeof breakpoints;
  duration: typeof duration;
  blur: typeof blur;
}

export function buildTheme(name: ThemeName): Theme {
  return {
    name,
    colors: colors[name],
    typography,
    radii,
    spacing,
    touch,
    iconSizes,
    breakpoints,
    duration,
    blur,
  };
}

const FORCED_THEMES = {
  light: 'dia',
  posta: 'posta',
  dark: 'nit',
  vermell: 'vermell',
} as const satisfies Record<Exclude<ThemeMode, 'system'>, ThemeName>;

/**
 * Current theme (TG-947, TG-967): «Clar» is `dia`, «Posta» is `posta`, «Fosc» is `nit`,
 * «Vermell» is `vermell` and «Sistema» (the default) follows the device. Only «Seguir Sol»
 * belongs to another story.
 */
export function useTheme(): Theme {
  const scheme = useColorScheme();
  const mode = useThemeMode();
  if (mode === 'system') return buildTheme(scheme === 'dark' ? 'nit' : 'dia');
  return buildTheme(FORCED_THEMES[mode]);
}
