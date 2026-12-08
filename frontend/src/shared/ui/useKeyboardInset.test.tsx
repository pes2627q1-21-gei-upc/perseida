import { act, renderHook } from '@testing-library/react-native';
import { DeviceEventEmitter, Dimensions, Keyboard, Platform } from 'react-native';

import { useKeyboardInset } from './useKeyboardInset';

// Measured on a Pixel 10 Pro (edge to edge): window 918 dp, keyboard top at 557.7 dp.
const WINDOW_HEIGHT = 918;
const KEYBOARD_TOP = 557.7;
const shown = { endCoordinates: { height: 336, screenX: 0, screenY: KEYBOARD_TOP, width: 411 } };
const hidden = { endCoordinates: { height: 0, screenX: 0, screenY: WINDOW_HEIGHT, width: 411 } };

async function emit(name: string, event: unknown) {
  await act(async () => {
    DeviceEventEmitter.emit(name, event);
  });
}

describe('useKeyboardInset', () => {
  beforeEach(() => {
    jest.spyOn(Dimensions, 'get').mockReturnValue({
      width: 411,
      height: WINDOW_HEIGHT,
      scale: 2.625,
      fontScale: 1,
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('on Android', () => {
    beforeEach(() => {
      jest.replaceProperty(Platform, 'OS', 'android');
    });

    it('is zero while the keyboard is down', async () => {
      const { result } = await renderHook(() => useKeyboardInset());

      expect(result.current).toBe(0);
    });

    it('covers what the keyboard hides of the window once it is up', async () => {
      const { result } = await renderHook(() => useKeyboardInset());

      await emit('keyboardDidShow', shown);

      expect(result.current).toBeCloseTo(WINDOW_HEIGHT - KEYBOARD_TOP, 5);
    });

    it('follows the keyboard when it changes height', async () => {
      const { result } = await renderHook(() => useKeyboardInset());
      await emit('keyboardDidShow', shown);

      await emit('keyboardDidShow', {
        endCoordinates: { ...shown.endCoordinates, screenY: 600 },
      });

      expect(result.current).toBe(WINDOW_HEIGHT - 600);
    });

    it('goes back to zero when the keyboard goes away', async () => {
      const { result } = await renderHook(() => useKeyboardInset());
      await emit('keyboardDidShow', shown);

      await emit('keyboardDidHide', hidden);

      expect(result.current).toBe(0);
    });

    it('never goes below zero when the keyboard reports a position outside the window', async () => {
      const { result } = await renderHook(() => useKeyboardInset());

      await emit('keyboardDidShow', {
        endCoordinates: { ...shown.endCoordinates, screenY: WINDOW_HEIGHT + 40 },
      });

      expect(result.current).toBe(0);
    });

    it('stops listening when it unmounts', async () => {
      const remove = jest.fn();
      const listen = jest.spyOn(Keyboard, 'addListener').mockReturnValue({ remove });
      const { unmount } = await renderHook(() => useKeyboardInset());

      await unmount();

      expect(listen).toHaveBeenCalledWith('keyboardDidShow', expect.any(Function));
      expect(listen).toHaveBeenCalledWith('keyboardDidHide', expect.any(Function));
      expect(remove).toHaveBeenCalledTimes(2);
    });
  });

  describe('on iOS', () => {
    beforeEach(() => {
      jest.replaceProperty(Platform, 'OS', 'ios');
    });

    it('stays zero: the keyboard avoiding view already moves the content', async () => {
      const { result } = await renderHook(() => useKeyboardInset());

      await emit('keyboardWillShow', shown);
      await emit('keyboardDidShow', shown);

      expect(result.current).toBe(0);
    });
  });
});
