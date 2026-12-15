import type * as ThemeStorage from './themeStorage';
// A static import, so Stryker's related-tests run (findRelatedTests) knows this test covers it.
import * as WebThemeStorage from './themeStorage.web';

function fakeStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: jest.fn((key: string) => data.get(key) ?? null),
    setItem: jest.fn((key: string, value: string) => void data.set(key, value)),
  };
}

function setLocalStorage(value: unknown) {
  Object.defineProperty(globalThis, 'localStorage', {
    value,
    configurable: true,
    writable: true,
  });
}

function loadModule(): typeof ThemeStorage {
  return WebThemeStorage satisfies typeof ThemeStorage;
}

let local: ReturnType<typeof fakeStorage>;

beforeEach(() => {
  local = fakeStorage();
  setLocalStorage(local);
});

describe('themeStorage (web)', () => {
  it('TG-947: keeps the theme mode in localStorage and reads it back', async () => {
    const { getSavedThemeMode, saveThemeMode } = loadModule();

    await saveThemeMode('light');

    expect(local.setItem).toHaveBeenCalledWith('perseida.themeMode', 'light');
    expect(await getSavedThemeMode()).toBe('light');
  });

  it('returns null when nothing valid is stored', async () => {
    const { getSavedThemeMode } = loadModule();
    expect(await getSavedThemeMode()).toBeNull();

    local.data.set('perseida.themeMode', 'vermell');
    expect(await getSavedThemeMode()).toBeNull();
  });

  it('does not fail when localStorage is blocked', async () => {
    const { getSavedThemeMode, saveThemeMode } = loadModule();
    setLocalStorage({
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    });

    await expect(saveThemeMode('dark')).resolves.toBeUndefined();
    expect(await getSavedThemeMode()).toBeNull();
  });
});
