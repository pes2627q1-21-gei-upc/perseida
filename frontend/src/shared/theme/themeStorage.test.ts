import * as SecureStore from 'expo-secure-store';

import { getSavedThemeMode, saveThemeMode } from './themeStorage';

// SecureStore is native: an in-memory map stands in for the device storage.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

afterEach(async () => {
  await SecureStore.deleteItemAsync('perseida.themeMode');
  jest.clearAllMocks();
});

describe('themeStorage', () => {
  it('TG-947: stores the theme mode on the device and reads it back', async () => {
    await saveThemeMode('dark');

    expect(await getSavedThemeMode()).toBe('dark');
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith('perseida.themeMode', 'dark');
  });

  it.each(['posta', 'vermell'] as const)('TG-967: stores and reads the mode «%s»', async (mode) => {
    await saveThemeMode(mode);

    expect(await getSavedThemeMode()).toBe(mode);
  });

  it('returns null when nothing was saved', async () => {
    expect(await getSavedThemeMode()).toBeNull();
  });

  it('returns null for a stored value that is not a theme mode', async () => {
    await SecureStore.setItemAsync('perseida.themeMode', 'blau');

    expect(await getSavedThemeMode()).toBeNull();
  });

  it('returns null when the device storage fails', async () => {
    jest.mocked(SecureStore.getItemAsync).mockRejectedValueOnce(new Error('keychain locked'));

    expect(await getSavedThemeMode()).toBeNull();
  });

  it('does not fail when the device storage cannot save', async () => {
    jest.mocked(SecureStore.setItemAsync).mockRejectedValueOnce(new Error('keychain locked'));

    await expect(saveThemeMode('light')).resolves.toBeUndefined();
  });
});
