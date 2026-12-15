import { renderHook, waitFor } from '@testing-library/react-native';

import { useThemeMode } from './themeMode';

jest.mock('./themeStorage', () => ({
  getSavedThemeMode: jest.fn(async () => 'dark'),
  saveThemeMode: jest.fn(async () => undefined),
}));

describe('theme mode on start (TG-947)', () => {
  it('applies the mode saved on the device when the app opens', async () => {
    const { result } = await renderHook(() => useThemeMode());

    await waitFor(() => expect(result.current).toBe('dark'));
  });
});
