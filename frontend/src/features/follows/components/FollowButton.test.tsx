/**
 * TG-62 (PR 4a, tasks UI and texts/a11y): the «Segueix» button. Contract seen by the person and
 * by the screen reader: role, label, state, what a press does, the confirmation to stop following,
 * the announcements and the pending note. `useFollowState` has its own tests (PR 3): here it is
 * a controlled stand-in, so each state of the button can be set at will.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo, StyleSheet } from 'react-native';

import { mockUserProfile } from '../../../../__mocks__/profile';
import i18n from '../../../shared/i18n';
import { iconSizes } from '../../../shared/theme';
import { useCalmMotion } from '../../../shared/ui/useCalmMotion';
import { getCurrentUser } from '../../auth/api/getCurrentUser';
import { currentUserKeys } from '../../auth/hooks/useCurrentUser';
import { profileKeys } from '../../profile/hooks/useUserProfile';
import { hapticSuccess } from '../haptics';
import { FollowButton } from './FollowButton';

interface MockState {
  isFollowing: boolean | undefined;
  isPending: boolean;
  isBusy: boolean;
  isUnavailable: boolean;
  retry: jest.Mock;
  toggle: jest.Mock;
}
let mockState: MockState;
const mockUsedWith: unknown[] = [];

jest.mock('../hooks/useFollowState', () => ({
  useFollowState: (user: unknown) => {
    mockUsedWith.push(user);
    return mockState;
  },
}));
jest.mock('../../auth/api/getCurrentUser', () => ({ getCurrentUser: jest.fn() }));
jest.mock('../haptics', () => ({ hapticSuccess: jest.fn() }));
jest.mock('../../../shared/ui/useCalmMotion', () => ({ useCalmMotion: jest.fn() }));

const MARTA = { id: '01a19288-a3f6-7576-a37b-8926ca81b9aa', displayName: 'Marta Vidal' };

async function renderButton(user = MARTA, { sessionKnown = true, onGlass = false } = {}) {
  const client = new QueryClient();
  // The session user, in whichever hook the button reads it from.
  if (sessionKnown) {
    client.setQueryData(currentUserKeys.me(), mockUserProfile);
    client.setQueryData(profileKeys.me(), mockUserProfile);
  }
  // A new element each time: React skips drawing again one that is the very same object.
  const tree = () => (
    <QueryClientProvider client={client}>
      <FollowButton user={{ ...user }} onGlass={onGlass} />
    </QueryClientProvider>
  );
  const view = await render(tree());
  // Draw it again after the test changed `mockState`, as a hook that changes would.
  return Object.assign(view, { update: () => view.rerender(tree()) });
}

const followButton = () => screen.getByRole('button', { name: 'Segueix Marta Vidal' });
const unfollowButton = () => screen.getByRole('button', { name: 'Deixa de seguir Marta Vidal' });

let announce: jest.SpyInstance;

beforeEach(async () => {
  jest.clearAllMocks();
  mockUsedWith.length = 0;
  await i18n.changeLanguage('ca');
  mockState = {
    isFollowing: false,
    isPending: false,
    isBusy: false,
    isUnavailable: false,
    retry: jest.fn(),
    toggle: jest.fn(),
  };
  jest.mocked(useCalmMotion).mockReturnValue(false);
  jest.mocked(hapticSuccess).mockResolvedValue(undefined);
  announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});

afterEach(() => {
  jest.useRealTimers();
  announce.mockRestore();
});

describe('FollowButton: who and when (TG-62)', () => {
  it('reads the follow state of the user it is given', async () => {
    await renderButton();

    expect(mockUsedWith[0]).toEqual(MARTA);
  });

  it('is not shown on the own profile', async () => {
    await renderButton({ ...MARTA, id: mockUserProfile.id });

    expect(screen.queryByRole('button')).toBeNull();
  });

  it('while it is not known, it is a disabled or busy button with the same label that ignores taps', async () => {
    mockState = { ...mockState, isFollowing: undefined };

    await renderButton();

    const button = followButton();
    const { busy, disabled } = button.props.accessibilityState ?? {};
    expect(busy === true || disabled === true).toBe(true);
    await fireEvent.press(button);
    expect(mockState.toggle).not.toHaveBeenCalled();
    expect(screen.queryByText('Deixa de seguir')).toBeNull();
  });
});

describe('FollowButton: the session user (TG-62)', () => {
  it('only reads who is signed in; it never asks the server by itself', async () => {
    await renderButton(MARTA, { sessionKnown: false });

    expect(getCurrentUser).not.toHaveBeenCalled();
  });
});

describe('FollowButton: not followed (TG-62)', () => {
  it('shows «Segueix» and names the user for screen readers; the label already tells the state, so it is not «selected» (TG-666)', async () => {
    await renderButton();

    expect(screen.getByText('Segueix')).toBeOnTheScreen();
    expect(followButton().props.accessibilityState.selected).toBeUndefined();
  });

  it('follows at once on a press, with no confirmation', async () => {
    await renderButton();

    await fireEvent.press(followButton());

    expect(mockState.toggle).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Podràs tornar a seguir aquest compte quan vulguis.')).toBeNull();
  });

  it('gives the success haptic and announces it to the screen reader', async () => {
    await renderButton();

    await fireEvent.press(followButton());

    expect(hapticSuccess).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith('Ara segueixes Marta Vidal');
  });

  it('is at least 44 high to touch', async () => {
    await renderButton();

    const style = StyleSheet.flatten(followButton().props.style) as { minHeight?: number };
    expect(style.minHeight).toBeGreaterThanOrEqual(44);
  });
});

describe('FollowButton: followed (TG-62)', () => {
  beforeEach(() => {
    mockState = { ...mockState, isFollowing: true };
  });

  it('shows «Deixa de seguir» and names the user; the label already tells the state, so it is not «selected» (TG-666)', async () => {
    await renderButton();

    expect(screen.getByText('Deixa de seguir')).toBeOnTheScreen();
    expect(unfollowButton().props.accessibilityState.selected).toBeUndefined();
  });

  it('puts «Deixa de seguir» on its own glass panel, so it reads over the bare sky', async () => {
    await renderButton();

    expect(screen.getAllByTestId('glass-panel')).toHaveLength(1);
  });

  it('adds no glass of its own on a surface that is glass already (the quick card)', async () => {
    await renderButton(MARTA, { onGlass: true });

    expect(screen.queryByTestId('glass-panel')).toBeNull();
    expect(unfollowButton()).toBeOnTheScreen();
  });

  it('is at least 44 high to touch', async () => {
    await renderButton();

    const style = StyleSheet.flatten(unfollowButton().props.style) as { minHeight?: number };
    expect(style.minHeight).toBeGreaterThanOrEqual(44);
  });

  it('asks before stopping: nothing changes until it is confirmed', async () => {
    await renderButton();

    await fireEvent.press(unfollowButton());

    expect(screen.getByRole('header', { name: 'Deixar de seguir Marta Vidal?' })).toBeOnTheScreen();
    expect(
      screen.getByText('Podràs tornar a seguir aquest compte quan vulguis.'),
    ).toBeOnTheScreen();
    expect(mockState.toggle).not.toHaveBeenCalled();
    expect(announce).not.toHaveBeenCalled();
  });

  it('stops following on «Deixa de seguir» of the dialog, and announces it', async () => {
    await renderButton();
    await fireEvent.press(unfollowButton());

    await fireEvent.press(screen.getByRole('button', { name: 'Deixa de seguir' }));

    expect(mockState.toggle).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith('Has deixat de seguir Marta Vidal');
  });

  it('closes the dialog once it is confirmed', async () => {
    await renderButton();
    await fireEvent.press(unfollowButton());

    await fireEvent.press(screen.getByRole('button', { name: 'Deixa de seguir' }));

    await waitFor(() =>
      expect(screen.queryByText('Podràs tornar a seguir aquest compte quan vulguis.')).toBeNull(),
    );
  });

  it('does nothing on «Cancel·la»: no change, no haptic, no announcement, dialog closed', async () => {
    await renderButton();
    await fireEvent.press(unfollowButton());

    await fireEvent.press(screen.getByRole('button', { name: 'Cancel·la' }));

    expect(mockState.toggle).not.toHaveBeenCalled();
    expect(hapticSuccess).not.toHaveBeenCalled();
    expect(announce).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.queryByText('Podràs tornar a seguir aquest compte quan vulguis.')).toBeNull(),
    );
  });
});

describe('FollowButton: waiting for connection (TG-62)', () => {
  /** The closest ancestor (or the node) that is a polite live region. */
  function liveRegionOf(node: { parent: unknown; props: Record<string, unknown> } | null) {
    let current = node;
    while (current) {
      if (current.props.accessibilityLiveRegion === 'polite') return current;
      current = current.parent as typeof node;
    }
    return null;
  }

  it('says the follow will be sent when there is connection, in a polite live region', async () => {
    mockState = { ...mockState, isFollowing: true, isPending: true };

    await renderButton();

    const note = screen.getByText("S'enviarà quan hi hagi connexió");
    expect(liveRegionOf(note)).not.toBeNull();
  });

  it('keeps the button active meanwhile', async () => {
    mockState = { ...mockState, isFollowing: true, isPending: true };

    await renderButton();

    expect(unfollowButton().props.accessibilityState.disabled).not.toBe(true);
  });

  it('says nothing when nothing waits', async () => {
    await renderButton();

    expect(screen.queryByText("S'enviarà quan hi hagi connexió")).toBeNull();
  });

  it('announces the note once to the screen reader when it appears (iOS does not read live regions by itself)', async () => {
    mockState = { ...mockState, isFollowing: true, isPending: false };
    const view = await renderButton();
    expect(announce).not.toHaveBeenCalledWith("S'enviarà quan hi hagi connexió");

    mockState = { ...mockState, isPending: true };
    await view.update();
    await view.update();

    const times = announce.mock.calls.filter(
      ([text]) => text === "S'enviarà quan hi hagi connexió",
    );
    expect(times).toHaveLength(1);
  });
});

describe('FollowButton: the focus does not get lost when it changes (TG-62)', () => {
  let focus: jest.SpyInstance;
  beforeEach(() => {
    focus = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => {});
  });
  afterEach(() => focus.mockRestore());

  it('does not move the focus when it is first drawn', async () => {
    await renderButton();

    expect(focus).not.toHaveBeenCalled();
  });

  it('gives the focus back to the button after it turns into «Deixa de seguir»', async () => {
    const view = await renderButton();

    mockState = { ...mockState, isFollowing: true };
    await view.update();

    await waitFor(() => expect(focus).toHaveBeenCalledTimes(1));
    expect(focus).toHaveBeenCalledWith(expect.anything(), 'focus');
  });

  it('gives it back after it turns into «Segueix» too', async () => {
    mockState = { ...mockState, isFollowing: true };
    const view = await renderButton();

    mockState = { ...mockState, isFollowing: false };
    await view.update();

    await waitFor(() => expect(focus).toHaveBeenCalledTimes(1));
  });

  it('does not take the focus when what changes is only a note', async () => {
    const view = await renderButton();

    mockState = { ...mockState, isPending: true };
    await view.update();

    expect(focus).not.toHaveBeenCalled();
  });
});

describe('FollowButton: when the list of followed users cannot be read (TG-62)', () => {
  beforeEach(() => {
    mockState = { ...mockState, isFollowing: undefined, isUnavailable: true };
  });

  it('is disabled, not busy for ever, and says why', async () => {
    await renderButton();

    const state = followButton().props.accessibilityState;
    expect(state.disabled).toBe(true);
    expect(state.busy).not.toBe(true);
    const why = i18n.t('follows.unavailable');
    expect(why).not.toBe('follows.unavailable');
    expect(screen.getByText(why)).toBeOnTheScreen();
  });

  it('announces why, in a polite live region and to the screen reader', async () => {
    await renderButton();

    const why = i18n.t('follows.unavailable');
    expect(announce).toHaveBeenCalledWith(why);
    const note = screen.getByText(why);
    let node: { parent: unknown; props: Record<string, unknown> } | null = note;
    let live = false;
    while (node && !live) {
      live = node.props.accessibilityLiveRegion === 'polite';
      node = node.parent as typeof node;
    }
    expect(live).toBe(true);
  });

  it('offers to try again, and does it', async () => {
    await renderButton();

    await fireEvent.press(screen.getByRole('button', { name: 'Torna-ho a provar' }));

    expect(mockState.retry).toHaveBeenCalledTimes(1);
  });

  it('shows neither the note nor the retry when the list is known or just loading', async () => {
    mockState = { ...mockState, isUnavailable: false };

    await renderButton();

    expect(screen.queryByText(i18n.t('follows.unavailable'))).toBeNull();
    expect(screen.queryByRole('button', { name: 'Torna-ho a provar' })).toBeNull();
  });
});

describe('FollowButton: the satellite (TG-62)', () => {
  beforeEach(() => jest.useFakeTimers());

  it('orbits the icon for a moment after following, then goes away', async () => {
    await renderButton();

    await fireEvent.press(followButton());
    expect(screen.getByTestId('follow-orbit', { includeHiddenElements: true })).toBeTruthy();

    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    expect(screen.queryByTestId('follow-orbit', { includeHiddenElements: true })).not.toBeNull();

    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(screen.queryByTestId('follow-orbit', { includeHiddenElements: true })).toBeNull();
  });

  it('does not orbit with reduced motion (or a screen reader): the follow still works', async () => {
    jest.mocked(useCalmMotion).mockReturnValue(true);
    await renderButton();

    await fireEvent.press(followButton());

    expect(screen.queryByTestId('follow-orbit', { includeHiddenElements: true })).toBeNull();
    expect(mockState.toggle).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith('Ara segueixes Marta Vidal');
  });

  it('shows a still ring instead, for a moment, with reduced motion', async () => {
    jest.mocked(useCalmMotion).mockReturnValue(true);
    await renderButton();
    expect(screen.queryByTestId('follow-done', { includeHiddenElements: true })).toBeNull();

    await fireEvent.press(followButton());
    expect(screen.getByTestId('follow-done', { includeHiddenElements: true })).toBeTruthy();

    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(screen.queryByTestId('follow-done', { includeHiddenElements: true })).toBeNull();
  });

  it('gives the still ring a size that can be seen: at least as big as the icon, and square', async () => {
    jest.mocked(useCalmMotion).mockReturnValue(true);
    await renderButton();

    await fireEvent.press(followButton());

    const ring = screen.getByTestId('follow-done', { includeHiddenElements: true });
    const style = StyleSheet.flatten(ring.props.style) as { width?: number; height?: number };
    expect(style.width).toBeGreaterThanOrEqual(iconSizes.sm);
    expect(style.height).toBe(style.width);
  });

  it('does not show the still ring when the satellite is the one that moves', async () => {
    await renderButton();

    await fireEvent.press(followButton());

    expect(screen.queryByTestId('follow-done', { includeHiddenElements: true })).toBeNull();
  });

  it('starts the countdown only when a follow is celebrated, and drops it if the button goes away', async () => {
    const set = jest.spyOn(globalThis, 'setTimeout');
    const clear = jest.spyOn(globalThis, 'clearTimeout');
    const countdowns = () => set.mock.calls.filter(([, ms]) => ms === 600).length;
    const view = await renderButton();
    expect(countdowns()).toBe(0);

    await fireEvent.press(followButton());
    expect(countdowns()).toBe(1);
    const index = set.mock.calls.findIndex(([, ms]) => ms === 600);
    const timer = set.mock.results[index]?.value;

    await act(async () => {
      view.unmount();
    });
    const cleared = clear.mock.calls.some(([id]) => Number(id) === Number(timer));
    // Put the real timers back: a spy left on the globals leaks into the next tests (Stryker's
    // runner, which reuses the process, then loses `setTimeout` altogether).
    set.mockRestore();
    clear.mockRestore();
    expect(cleared).toBe(true);
  });

  it('does not orbit when stopping to follow', async () => {
    mockState = { ...mockState, isFollowing: true };
    await renderButton();
    await fireEvent.press(unfollowButton());

    await fireEvent.press(screen.getByRole('button', { name: 'Deixa de seguir' }));

    expect(screen.queryByTestId('follow-orbit', { includeHiddenElements: true })).toBeNull();
  });
});

describe('FollowButton: languages (TG-62)', () => {
  it.each(['es', 'en'])(
    'is labelled in %s, with the name, never with a key or Catalan',
    async (language) => {
      await i18n.changeLanguage(language);

      await renderButton();

      const label = screen.getByRole('button').props.accessibilityLabel as string;
      expect(label).toContain('Marta Vidal');
      expect(label).not.toContain('follows.');
      expect(label).not.toBe('Segueix Marta Vidal');
    },
  );
});
