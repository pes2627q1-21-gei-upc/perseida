import { isThemeMode, type ThemeMode } from './themeMode';

// expo-secure-store does not exist on the web: the mode lives in localStorage. It is not a secret.
const THEME_MODE_KEY = 'perseida.themeMode';

export async function saveThemeMode(mode: ThemeMode): Promise<void> {
  try {
    globalThis.localStorage.setItem(THEME_MODE_KEY, mode);
  } catch {
    // Blocked or full storage: the theme still applies in this session.
  }
}

/** The mode last saved in this browser, or null if there is none or it cannot be read. */
export async function getSavedThemeMode(): Promise<ThemeMode | null> {
  try {
    const value = globalThis.localStorage.getItem(THEME_MODE_KEY);
    return isThemeMode(value) ? value : null;
  } catch {
    return null;
  }
}
