import { act, renderHook } from '@testing-library/react-native';
import { AccessibilityInfo, Platform } from 'react-native';

import { useScreenReaderEnabled } from './useScreenReaderEnabled';

type Listener = (enabled: boolean) => void;

describe('useScreenReaderEnabled (TG-833)', () => {
  let listener: Listener | undefined;
  const remove = jest.fn();

  beforeEach(() => {
    listener = undefined;
    remove.mockClear();
    jest.spyOn(AccessibilityInfo, 'addEventListener').mockImplementation(((
      _event: string,
      handler: Listener,
    ) => {
      listener = handler;
      return { remove };
    }) as never);
  });

  afterEach(() => jest.restoreAllMocks());

  it('is false until the system says there is a screen reader', async () => {
    jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(false);

    const { result } = await renderHook(() => useScreenReaderEnabled());

    expect(result.current).toBe(false);
  });

  it('is true when a screen reader (TalkBack, VoiceOver) is on at start', async () => {
    jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(true);

    const { result } = await renderHook(() => useScreenReaderEnabled());

    await act(async () => undefined);
    expect(result.current).toBe(true);
  });

  it('follows the screen reader being switched on and off while the app is open', async () => {
    jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(false);
    const { result } = await renderHook(() => useScreenReaderEnabled());

    await act(async () => listener?.(true));
    expect(result.current).toBe(true);
    await act(async () => listener?.(false));
    expect(result.current).toBe(false);
  });

  it('stops listening when the component goes away', async () => {
    jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(false);
    const { unmount } = await renderHook(() => useScreenReaderEnabled());

    await unmount();

    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('stays false when the system cannot tell (the promise fails)', async () => {
    jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockRejectedValue(new Error('no'));

    const { result } = await renderHook(() => useScreenReaderEnabled());

    await act(async () => undefined);
    expect(result.current).toBe(false);
  });

  describe('on the web', () => {
    const original = Platform.OS;
    beforeEach(() => {
      Platform.OS = 'web';
    });
    afterEach(() => {
      Platform.OS = original;
    });

    // react-native-web answers `true` to isScreenReaderEnabled() always, so the scenes would
    // stand still for everybody (the admin panel included); there only reduced motion counts.
    it('is false even if react-native-web says there is a screen reader', async () => {
      const ask = jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(true);
      ask.mockClear();

      const { result } = await renderHook(() => useScreenReaderEnabled());

      await act(async () => undefined);
      expect(result.current).toBe(false);
      expect(ask).not.toHaveBeenCalled();
    });
  });
});
