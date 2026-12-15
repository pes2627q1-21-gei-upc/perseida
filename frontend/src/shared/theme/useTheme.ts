import { useColorScheme } from 'react-native';

import { type ThemeColors, type ThemeName, colors } from './colors';
import { blur, breakpoints, duration, iconSizes, radii, spacing, touch } from './layout';
import { useThemeMode } from './themeMode';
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

/**
 * Current theme (TG-947): «Clar» is `dia`, «Fosc» is `nit` and «Sistema» (the default) follows
 * the device. «Seguir Sol» and the red mode belong to another story.
 */
export function useTheme(): Theme {
  const scheme = useColorScheme();
  const mode = useThemeMode();
  // Stryker disable all: every render of every screen runs these lines, so each mutant reruns
  // the whole suite and the CI mutation job times out (TG-947). themeMode.test covers them.
  const dark = mode === 'system' ? scheme === 'dark' : mode === 'dark';
  return buildTheme(dark ? 'nit' : 'dia');
  // Stryker restore all
}
