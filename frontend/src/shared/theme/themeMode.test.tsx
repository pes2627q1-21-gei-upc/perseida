import { act, renderHook } from '@testing-library/react-native';
import * as ReactNative from 'react-native';

import { saveThemeMode } from './themeStorage';
import { isThemeMode, setThemeMode, THEME_MODES, useThemeMode } from './themeMode';
import { useTheme } from './useTheme';

jest.mock('./themeStorage', () => ({
  getSavedThemeMode: jest.fn(async () => null),
  saveThemeMode: jest.fn(async () => undefined),
}));

afterEach(async () => {
  await act(async () => setThemeMode('system'));
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

describe('theme mode (TG-947)', () => {
  it('follows the system by default: light is `dia`, dark is `nit`', async () => {
    const spy = jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('light');
    const { result, rerender } = await renderHook(() => useTheme());
    expect(result.current.name).toBe('dia');

    spy.mockReturnValue('dark');
    await rerender({});
    expect(result.current.name).toBe('nit');
  });

  it('«Clar» forces `dia` even when the system is dark', async () => {
    jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('dark');
    const { result } = await renderHook(() => useTheme());

    await act(async () => setThemeMode('light'));

    expect(result.current.name).toBe('dia');
  });

  it('«Fosc» forces `nit` even when the system is light', async () => {
    jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('light');
    const { result } = await renderHook(() => useTheme());

    await act(async () => setThemeMode('dark'));

    expect(result.current.name).toBe('nit');
  });

  it('exposes the chosen mode and saves it on the device', async () => {
    const { result } = await renderHook(() => useThemeMode());
    expect(result.current).toBe('system');

    await act(async () => setThemeMode('dark'));

    expect(result.current).toBe('dark');
    expect(saveThemeMode).toHaveBeenCalledWith('dark');
  });

  it('TG-967: «Posta» forces `posta` and «Vermell» forces `vermell`, whatever the system says', async () => {
    jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('dark');
    const { result } = await renderHook(() => useTheme());

    await act(async () => setThemeMode('posta'));
    expect(result.current.name).toBe('posta');

    await act(async () => setThemeMode('vermell'));
    expect(result.current.name).toBe('vermell');
  });

  it('TG-967: saves «posta» and «vermell» on the device', async () => {
    await act(async () => setThemeMode('posta'));
    expect(saveThemeMode).toHaveBeenCalledWith('posta');

    await act(async () => setThemeMode('vermell'));
    expect(saveThemeMode).toHaveBeenCalledWith('vermell');
  });

  it('TG-967: the five modes are valid and anything else is not', () => {
    expect([...THEME_MODES].sort()).toEqual(['dark', 'light', 'posta', 'system', 'vermell']);
    for (const mode of ['system', 'light', 'posta', 'dark', 'vermell']) {
      expect(isThemeMode(mode)).toBe(true);
    }
    for (const bad of ['nit', 'dia', 'blau', '', null, undefined, 3]) {
      expect(isThemeMode(bad)).toBe(false);
    }
  });
});
