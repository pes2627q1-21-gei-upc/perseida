import { act, renderHook, waitFor } from '@testing-library/react-native';

import { getSavedThemeMode } from './themeStorage';
import { hydrateThemeMode, useThemeMode } from './themeMode';

jest.mock('./themeStorage', () => ({
  getSavedThemeMode: jest.fn(async () => 'dark'),
  saveThemeMode: jest.fn(async () => undefined),
}));

describe('theme mode on start (TG-947)', () => {
  it('the hook does not read the device by itself: it only reads the store', async () => {
    const { result } = await renderHook(() => useThemeMode());

    expect(result.current).toBe('system');
    expect(getSavedThemeMode).not.toHaveBeenCalled();
  });

  it('applies the mode saved on the device when the app opens', async () => {
    const { result } = await renderHook(() => useThemeMode());

    await act(async () => hydrateThemeMode());

    await waitFor(() => expect(result.current).toBe('dark'));
  });

  it('reads the device only once', async () => {
    await act(async () => hydrateThemeMode());
    await act(async () => hydrateThemeMode());

    expect(getSavedThemeMode).toHaveBeenCalledTimes(1);
  });
});
