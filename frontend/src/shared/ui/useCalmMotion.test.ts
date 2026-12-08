import { renderHook } from '@testing-library/react-native';

import { useCalmMotion } from './useCalmMotion';
import { useScreenReaderEnabled } from './useScreenReaderEnabled';

jest.mock('./useScreenReaderEnabled', () => ({ useScreenReaderEnabled: jest.fn(() => false) }));
let mockReduceMotion = false;
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => mockReduceMotion }));

describe('useCalmMotion (TG-833)', () => {
  beforeEach(() => {
    mockReduceMotion = false;
    jest.mocked(useScreenReaderEnabled).mockReturnValue(false);
  });

  it('is false when the system asks nothing', async () => {
    const { result } = await renderHook(() => useCalmMotion());
    expect(result.current).toBe(false);
  });

  it('is true with reduced motion', async () => {
    mockReduceMotion = true;
    const { result } = await renderHook(() => useCalmMotion());
    expect(result.current).toBe(true);
  });

  it('is true while a screen reader is on: scenes that never stop make it lose the focus', async () => {
    jest.mocked(useScreenReaderEnabled).mockReturnValue(true);
    const { result } = await renderHook(() => useCalmMotion());
    expect(result.current).toBe(true);
  });
});
