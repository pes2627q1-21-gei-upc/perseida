import { act, renderHook } from '@testing-library/react-native';
import type {
  GestureResponderEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
  PanResponderGestureState,
} from 'react-native';
import { PanResponder } from 'react-native';

import { useSwipeToDismiss } from './useSwipeToDismiss';

// TG-940: el gest de lliscar per tancar. Els llindars (8 px per reclamar, 120 px per tancar) i
// la direcció (més vertical que horitzontal) es proven a la frontera, igual que la llista a dalt.

const EVENT = {} as GestureResponderEvent;
const CLAIM_DISTANCE = 8;
const DISMISS_DISTANCE = 120;

let createPanResponder: jest.SpyInstance;

function drag(dy: number, dx = 0) {
  return { dx, dy } as PanResponderGestureState;
}

function panConfig() {
  const config = createPanResponder.mock.calls.at(-1)?.[0];
  if (!config) throw new Error('the hook did not create a PanResponder');
  return config;
}

function claims(dy: number, dx = 0): boolean {
  return panConfig().onMoveShouldSetPanResponder?.(EVENT, drag(dy, dx)) ?? false;
}

function release(dy: number, dx = 0) {
  panConfig().onPanResponderRelease(EVENT, drag(dy, dx));
}

function scrollEvent(y: number) {
  return { nativeEvent: { contentOffset: { x: 0, y } } } as NativeSyntheticEvent<NativeScrollEvent>;
}

beforeEach(() => {
  createPanResponder = jest.spyOn(PanResponder, 'create');
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('useSwipeToDismiss claim (TG-940)', () => {
  it('claims a downward drag just past the claim distance, not at it', async () => {
    await renderHook(() => useSwipeToDismiss(jest.fn()));

    expect(claims(CLAIM_DISTANCE)).toBe(false);
    expect(claims(CLAIM_DISTANCE + 1)).toBe(true);
  });

  it('does not claim an upward drag', async () => {
    await renderHook(() => useSwipeToDismiss(jest.fn()));

    expect(claims(-100)).toBe(false);
  });

  it('does not claim a horizontal drag, in either direction', async () => {
    await renderHook(() => useSwipeToDismiss(jest.fn()));

    expect(claims(40, 200)).toBe(false);
    expect(claims(40, -200)).toBe(false);
  });

  it('does not claim a drag that is as horizontal as it is vertical', async () => {
    await renderHook(() => useSwipeToDismiss(jest.fn()));

    expect(claims(60, 60)).toBe(false);
    expect(claims(60, -60)).toBe(false);
    expect(claims(61, 60)).toBe(true);
  });
});

describe('useSwipeToDismiss release (TG-940)', () => {
  it('dismisses only when the drag is longer than the dismiss distance', async () => {
    const onDismiss = jest.fn();
    await renderHook(() => useSwipeToDismiss(onDismiss));

    release(DISMISS_DISTANCE);
    expect(onDismiss).not.toHaveBeenCalled();

    release(DISMISS_DISTANCE + 1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('calls the latest onDismiss after the callback changes', async () => {
    const first = jest.fn();
    const second = jest.fn();
    const { rerender } = await renderHook(({ cb }: { cb: () => void }) => useSwipeToDismiss(cb), {
      initialProps: { cb: first },
    });

    await rerender({ cb: second });
    release(DISMISS_DISTANCE + 1);

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});

describe('useSwipeToDismiss list position (TG-940)', () => {
  it('treats an offset of 0 and an overscroll bounce as the top of the list', async () => {
    const { result } = await renderHook(() => useSwipeToDismiss(jest.fn()));

    await act(async () => result.current.onScroll(scrollEvent(0)));
    expect(claims(100)).toBe(true);

    await act(async () => result.current.onScroll(scrollEvent(-20)));
    expect(claims(100)).toBe(true);
  });

  it('stops claiming as soon as the list is one pixel below the top', async () => {
    const { result } = await renderHook(() => useSwipeToDismiss(jest.fn()));

    await act(async () => result.current.onScroll(scrollEvent(1)));

    expect(claims(100)).toBe(false);
  });

  it('claims again and dismisses once the list is scrolled back to the top', async () => {
    const onDismiss = jest.fn();
    const { result } = await renderHook(() => useSwipeToDismiss(onDismiss));

    await act(async () => result.current.onScroll(scrollEvent(200)));
    release(DISMISS_DISTANCE + 50);
    expect(onDismiss).not.toHaveBeenCalled();

    await act(async () => result.current.onScroll(scrollEvent(0)));
    expect(claims(100)).toBe(true);
    release(DISMISS_DISTANCE + 50);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
