import { act, renderHook } from '@testing-library/react-native';

import { getSavedThemeMode } from './themeStorage';
import { hydrateThemeMode, setThemeMode, type ThemeMode, useThemeMode } from './themeMode';

jest.mock('./themeStorage', () => ({
  getSavedThemeMode: jest.fn(),
  saveThemeMode: jest.fn(async () => undefined),
}));

describe('theme mode chosen while the device is still being read (TG-947)', () => {
  it('the new choice stands over the mode saved before', async () => {
    let finishReading: (mode: ThemeMode) => void = () => undefined;
    jest.mocked(getSavedThemeMode).mockReturnValue(
      new Promise((resolve) => {
        finishReading = resolve;
      }),
    );
    const { result } = await renderHook(() => useThemeMode());

    let reading: Promise<void> = Promise.resolve();
    await act(async () => {
      reading = hydrateThemeMode();
    });
    await act(async () => setThemeMode('light'));
    await act(async () => {
      finishReading('dark');
      await reading;
    });

    expect(result.current).toBe('light');
  });
});
