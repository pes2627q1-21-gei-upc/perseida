import { renderHook } from '@testing-library/react-native';
import { Platform } from 'react-native';

import { useFocusOnWeb } from './useFocusOnWeb';

const heading = () => ({ focus: jest.fn(), tabIndex: 0 });

describe('useFocusOnWeb', () => {
  afterEach(() => jest.restoreAllMocks());

  it('on the web, makes the heading focusable and gives it the focus', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    const node = heading();

    await renderHook(() => useFocusOnWeb({ current: node } as never, true));

    expect(node.tabIndex).toBe(-1);
    expect(node.focus).toHaveBeenCalledTimes(1);
  });

  it('does not move the focus on a phone: the screen reader starts at the back button', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    const node = heading();

    await renderHook(() => useFocusOnWeb({ current: node } as never, true));

    expect(node.focus).not.toHaveBeenCalled();
  });

  it('waits until the heading is on the page', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    const node = heading();

    const { rerender } = await renderHook(
      ({ ready }: { ready: boolean }) => useFocusOnWeb({ current: node } as never, ready),
      { initialProps: { ready: false } },
    );
    expect(node.focus).not.toHaveBeenCalled();

    await rerender({ ready: true });
    expect(node.focus).toHaveBeenCalledTimes(1);
  });

  it('does nothing when there is no node yet', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');

    await expect(
      renderHook(() => useFocusOnWeb({ current: null } as never, true)),
    ).resolves.toBeDefined();
  });
});
