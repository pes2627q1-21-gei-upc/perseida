import { renderHook } from '@testing-library/react-native';
import { Platform } from 'react-native';

import { useFocusOnWeb } from './useFocusOnWeb';

const mockFocusCallbacks: Array<() => void> = [];
jest.mock('expo-router', () => ({
  useFocusEffect: (callback: () => void) => {
    mockFocusCallbacks.push(callback);
  },
}));

const heading = () => ({ focus: jest.fn(), tabIndex: 0 });

function focusRoute() {
  mockFocusCallbacks.at(-1)?.();
}

describe('useFocusOnWeb', () => {
  beforeEach(() => {
    mockFocusCallbacks.length = 0;
  });

  afterEach(() => jest.restoreAllMocks());

  it('on the web, makes the heading focusable when the route receives focus', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    const node = heading();

    await renderHook(() => useFocusOnWeb({ current: node } as never, true));
    focusRoute();

    expect(node.tabIndex).toBe(-1);
    expect(node.focus).toHaveBeenCalledTimes(1);
  });

  it('TG-55 restores heading focus when the route is reopened', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    const node = heading();

    await renderHook(() => useFocusOnWeb({ current: node } as never, true));
    focusRoute();
    focusRoute();

    expect(node.focus).toHaveBeenCalledTimes(2);
  });

  it('does not move the focus on a phone: the screen reader starts at the back button', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    const node = heading();

    await renderHook(() => useFocusOnWeb({ current: node } as never, true));
    focusRoute();

    expect(node.focus).not.toHaveBeenCalled();
  });

  it('waits until the heading is on the page', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    const node = heading();

    const { rerender } = await renderHook(
      ({ ready }: { ready: boolean }) => useFocusOnWeb({ current: node } as never, ready),
      { initialProps: { ready: false } },
    );
    focusRoute();
    expect(node.focus).not.toHaveBeenCalled();

    await rerender({ ready: true });
    focusRoute();
    expect(node.focus).toHaveBeenCalledTimes(1);
  });

  it('does nothing when there is no node yet', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');

    await renderHook(() => useFocusOnWeb({ current: null } as never, true));
    expect(() => focusRoute()).not.toThrow();
  });
});
