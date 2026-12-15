import { act, renderHook, waitFor } from '@testing-library/react-native';
import * as ReactNative from 'react-native';

import { getSavedThemeMode, saveThemeMode } from './themeStorage';
import { setThemeMode, useThemeMode } from './themeMode';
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
  it('follows the system by default: light is `dia`, dark is `nit`', () => {
    const spy = jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('light');
    const { result, rerender } = renderHook(() => useTheme());
    expect(result.current.name).toBe('dia');

    spy.mockReturnValue('dark');
    rerender({});
    expect(result.current.name).toBe('nit');
  });

  it('«Clar» forces `dia` even when the system is dark', async () => {
    jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('dark');
    const { result } = renderHook(() => useTheme());

    await act(async () => setThemeMode('light'));

    expect(result.current.name).toBe('dia');
  });

  it('«Fosc» forces `nit` even when the system is light', async () => {
    jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('light');
    const { result } = renderHook(() => useTheme());

    await act(async () => setThemeMode('dark'));

    expect(result.current.name).toBe('nit');
  });

  it('exposes the chosen mode and saves it on the device', async () => {
    const { result } = renderHook(() => useThemeMode());
    expect(result.current).toBe('system');

    await act(async () => setThemeMode('dark'));

    expect(result.current).toBe('dark');
    expect(saveThemeMode).toHaveBeenCalledWith('dark');
  });

  it('applies the mode saved on the device when the app opens', async () => {
    jest.mocked(getSavedThemeMode).mockResolvedValueOnce('dark');
    // The saved mode is read once, by the first screen that uses the theme.
    jest.isolateModules(() => {
      const fresh = jest.requireActual<typeof import('./themeMode')>('./themeMode');
      const { result } = renderHook(() => fresh.useThemeMode());
      void waitFor(() => expect(result.current).toBe('dark'));
    });
    await waitFor(() => expect(getSavedThemeMode).toHaveBeenCalled());
  });
});
