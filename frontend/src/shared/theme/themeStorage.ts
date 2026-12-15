import * as SecureStore from 'expo-secure-store';

import { isThemeMode, type ThemeMode } from './themeMode';

// Not a secret: SecureStore is only used because it is already in the app (ADR-0013) and
// there is no storage for plain data. The web has its own file (themeStorage.web.ts).
const THEME_MODE_KEY = 'perseida.themeMode';

export async function saveThemeMode(mode: ThemeMode): Promise<void> {
  try {
    await SecureStore.setItemAsync(THEME_MODE_KEY, mode);
  } catch {
    // The device cannot save it: the theme still applies in this session.
  }
}

/** The mode last saved on this device, or null if there is none or it cannot be read. */
export async function getSavedThemeMode(): Promise<ThemeMode | null> {
  try {
    const value = await SecureStore.getItemAsync(THEME_MODE_KEY);
    return isThemeMode(value) ? value : null;
  } catch {
    return null;
  }
}
