import { renderHook } from '@testing-library/react-native';

import { useCalmMotion } from './useCalmMotion';
import { useScreenReaderEnabled } from './useScreenReaderEnabled';

jest.mock('./useScreenReaderEnabled', () => ({ useScreenReaderEnabled: jest.fn(() => false) }));
let systemReduceMotion = false;
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => systemReduceMotion }));

describe('useCalmMotion (TG-833)', () => {
  beforeEach(() => {
    systemReduceMotion = false;
    jest.mocked(useScreenReaderEnabled).mockReturnValue(false);
  });

  it('is false when the system asks nothing', async () => {
    const { result } = await renderHook(() => useCalmMotion());
    expect(result.current).toBe(false);
  });

  it('is true with reduced motion', async () => {
    systemReduceMotion = true;
    const { result } = await renderHook(() => useCalmMotion());
    expect(result.current).toBe(true);
  });

  it('is true while a screen reader is on: scenes that never stop make it lose the focus', async () => {
    jest.mocked(useScreenReaderEnabled).mockReturnValue(true);
    const { result } = await renderHook(() => useCalmMotion());
    expect(result.current).toBe(true);
  });
});
