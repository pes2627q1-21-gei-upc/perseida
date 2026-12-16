/**
 * TG-62 (PR 4b): the quick card of a user, the way to follow or unfollow from anywhere a user is
 * seen. Contract seen by the person and by the screen reader: a modal sheet named after the user,
 * with the name as a header, the counters (never a false 0), the follow button, «Veure perfil»
 * and «Tanca». `usePublicUser` and `useFollowState` are controlled stand-ins: every state of the
 * card is set at will and the data is synchronous (lesson TG-59: no `findBy*` over the shell).
 *
 * Not checkable with RNTL (there is no real focus): that the focus goes into the card when it
 * opens and returns to the name that opened it. The test asserts what the platform needs for the
 * first (`accessibilityViewIsModal`, a Modal that is only there while open); the second is for
 * the manual check on a device or on the web.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import * as Reanimated from 'react-native-reanimated';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { mockPublicUser, mockUserProfile } from '../../../../__mocks__/profile';
import { AppError } from '../../../shared/errors';
import i18n from '../../../shared/i18n';
import * as theme from '../../../shared/theme';
import { spacing } from '../../../shared/theme';
import { showToast, ToastHost } from '../../../shared/ui/Toast';
import { currentUserKeys } from '../../auth/hooks/useCurrentUser';
import { profileKeys } from '../../profile/hooks/useUserProfile';
import { UserQuickCard } from './UserQuickCard';

const MARTA = { id: '01a19288-a3f6-7576-a37b-8926ca81b9aa', name: 'Marta Vidal' };

const mockPush = jest.fn();
const mockNavigate = jest.fn();
let mockWindowHeight = 800;
const mockRefetch = jest.fn();
const mockPublicUserCalls: string[] = [];
let mockPublic: Record<string, unknown>;
const mockFollowUsedWith: unknown[] = [];
let mockFollowing = false;

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, navigate: mockNavigate }),
}));
// The height of the window decides how tall the card can grow before it scrolls.
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: 390, height: mockWindowHeight, scale: 2, fontScale: 1 }),
}));
jest.mock('../../profile/hooks/usePublicUser', () => ({
  usePublicUser: (userId: string) => {
    mockPublicUserCalls.push(userId);
    return mockPublic;
  },
}));
jest.mock('../hooks/useFollowState', () => ({
  useFollowState: (user: unknown) => {
    mockFollowUsedWith.push(user);
    return { isFollowing: mockFollowing, isPending: false, isBusy: false, toggle: jest.fn() };
  },
}));
jest.mock('../haptics', () => ({ hapticSuccess: jest.fn() }));

function loaded(overrides: Record<string, unknown> = {}) {
  return {
    data: {
      ...mockPublicUser,
      id: MARTA.id,
      display_name: MARTA.name,
      followers_count: 3,
      following_count: 2,
      ...overrides,
    },
    isPending: false,
    isError: false,
    error: null,
    refetch: mockRefetch,
  };
}

const NO_INSETS = { top: 0, left: 0, right: 0, bottom: 0 };

async function renderCard({
  user = MARTA as { id: string; name: string } | null,
  onClose = jest.fn(),
  me = mockUserProfile.id as string | undefined,
  insets = NO_INSETS,
} = {}) {
  const client = new QueryClient();
  if (me !== undefined) {
    client.setQueryData(currentUserKeys.me(), { ...mockUserProfile, id: me });
    client.setQueryData(profileKeys.me(), { ...mockUserProfile, id: me });
  }
  await render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets }}>
      <QueryClientProvider client={client}>
        <UserQuickCard user={user} onClose={onClose} />
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
  return onClose;
}

const COUNTERS = /seguidor|seguit/;
const sheet = () => screen.getByLabelText('Targeta de Marta Vidal');

beforeEach(async () => {
  jest.clearAllMocks();
  mockPublicUserCalls.length = 0;
  mockFollowUsedWith.length = 0;
  mockFollowing = false;
  mockPublic = loaded();
  await i18n.changeLanguage('ca');
});

afterAll(() => i18n.changeLanguage('ca'));

describe('UserQuickCard: open and closed (TG-62)', () => {
  it('shows nothing while there is no user, and does not load a profile', async () => {
    await renderCard({ user: null });

    expect(screen.queryByLabelText(/^Targeta de/)).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    expect(mockPublicUserCalls.filter((id) => id !== '')).toEqual([]);
  });

  it('is a modal sheet named after the user, so a screen reader leaves the screen behind alone', async () => {
    await renderCard();

    expect(sheet().props.accessibilityViewIsModal).toBe(true);
    expect(screen.getByTestId('user-quick-card-modal').props.visible).toBe(true);
  });

  it('loads the public profile of the user it is opened for', async () => {
    await renderCard();

    expect(mockPublicUserCalls).toContain(MARTA.id);
  });

  it('shows the name as the title of the card, as a header', async () => {
    await renderCard();

    expect(within(sheet()).getByRole('header', { name: 'Marta Vidal' })).toBeOnTheScreen();
  });

  it('shows the avatar of the user, with the picture of the profile', async () => {
    mockPublic = loaded({ avatar_url: 'https://example.com/marta.png' });

    await renderCard();

    expect(
      screen.getByTestId('user-quick-card-avatar-image', { includeHiddenElements: true }).props
        .source,
    ).toEqual({
      uri: 'https://example.com/marta.png',
    });
  });

  it('shows the initial of the name in the avatar when there is no picture', async () => {
    mockPublic = loaded({ avatar_url: null });

    await renderCard();

    expect(
      within(
        screen.getByTestId('user-quick-card-avatar', { includeHiddenElements: true }),
      ).getByText('M', { includeHiddenElements: true }),
    ).toBeOnTheScreen();
  });
});

describe('UserQuickCard: closing it (TG-62)', () => {
  it('has a «Tanca» button that closes it', async () => {
    const onClose = await renderCard();

    await fireEvent.press(screen.getByRole('button', { name: 'Tanca' }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('closes with the back button of the system and with Escape on the web', async () => {
    const onClose = await renderCard();

    await fireEvent(screen.getByTestId('user-quick-card-modal'), 'requestClose');

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mockPush).not.toHaveBeenCalled();
  });
});

describe('UserQuickCard: «Veure perfil» (TG-62)', () => {
  it('closes the card and opens the public profile of the user', async () => {
    const onClose = await renderCard();

    await fireEvent.press(screen.getByRole('button', { name: 'Veure perfil' }));

    expect(onClose).toHaveBeenCalledTimes(1);
    // `navigate`, not `push`: from a profile that is already open it does not pile the same one up.
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith({
      pathname: '/users/[id]',
      params: { id: MARTA.id },
    });
    expect(mockPush).not.toHaveBeenCalled();
    // Closed first: the card is not left open over the profile it leads to.
    expect(onClose.mock.invocationCallOrder[0]).toBeLessThan(
      mockNavigate.mock.invocationCallOrder[0]!,
    );
  });

  it('is there while the profile loads: the user is known anyway', async () => {
    mockPublic = { data: undefined, isPending: true, isError: false, error: null };

    await renderCard();

    expect(screen.getByRole('button', { name: 'Veure perfil' })).toBeOnTheScreen();
  });

  it('is there when the profile fails to load', async () => {
    mockPublic = {
      data: undefined,
      isPending: false,
      isError: true,
      error: new AppError({ kind: 'network', code: 'NETWORK_ERROR', retryable: true }),
      refetch: mockRefetch,
    };

    await renderCard();

    expect(screen.getByRole('button', { name: 'Veure perfil' })).toBeOnTheScreen();
  });

  it('is there on the card of my own profile too', async () => {
    await renderCard({ me: MARTA.id });

    expect(screen.getByRole('button', { name: 'Veure perfil' })).toBeOnTheScreen();
  });
});

describe('UserQuickCard: the follow button (TG-62)', () => {
  it('offers to follow the user, with the name that the card was opened with', async () => {
    await renderCard();

    expect(screen.getByRole('button', { name: 'Segueix Marta Vidal' })).toBeOnTheScreen();
    expect(mockFollowUsedWith[0]).toEqual({ id: MARTA.id, displayName: MARTA.name });
  });

  it('shows «Deixa de seguir» straight on the glass of the card, not on a second glass panel inside it', async () => {
    mockFollowing = true;
    await renderCard();

    expect(screen.getByRole('button', { name: 'Deixa de seguir Marta Vidal' })).toBeOnTheScreen();
    expect(screen.getAllByTestId('glass-panel')).toHaveLength(1);
  });

  it('is not offered on my own profile', async () => {
    await renderCard({ me: MARTA.id });

    expect(screen.queryByRole('button', { name: /^Segueix|^Deixa de seguir/ })).toBeNull();
  });

  it('is offered while the profile still loads: its state comes from the followed set, not from it', async () => {
    mockPublic = { data: undefined, isPending: true, isError: false, error: null };

    await renderCard();

    expect(screen.getByRole('button', { name: 'Segueix Marta Vidal' })).toBeOnTheScreen();
  });
});

describe('UserQuickCard: the counters (TG-62, same as the public profile)', () => {
  /** The element a screen reader reads as one: the nearest `accessible` ancestor of the text. */
  function readAs(text: string) {
    let current = screen.getByText(text, { includeHiddenElements: true }).parent;
    while (current && current.props.accessible !== true) current = current.parent;
    return current;
  }

  it('shows the followers and the followed', async () => {
    await renderCard();

    expect(screen.getByText('3 seguidors', { includeHiddenElements: true })).toBeOnTheScreen();
    expect(screen.getByText('2 seguits', { includeHiddenElements: true })).toBeOnTheScreen();
  });

  it('reads both as one single element, with a comma between them, for the screen reader', async () => {
    await renderCard();

    const row = readAs('3 seguidors');
    expect(row?.props.accessibilityLabel).toBe('3 seguidors, 2 seguits');
    expect(readAs('2 seguits')).toBe(row);
  });

  it.each([
    [0, 0, '0 seguidors', '0 seguits'],
    [1, 1, '1 seguidor', '1 seguit'],
    [2, 5, '2 seguidors', '5 seguits'],
  ])('uses the plural of %i followers and %i followed', async (followers, following, a, b) => {
    mockPublic = loaded({ followers_count: followers, following_count: following });

    await renderCard();

    expect(screen.getByText(a, { includeHiddenElements: true })).toBeOnTheScreen();
    expect(screen.getByText(b, { includeHiddenElements: true })).toBeOnTheScreen();
  });

  it.each([
    ['both are', { followers_count: undefined, following_count: undefined }],
    ['the followers are', { followers_count: undefined, following_count: 2 }],
    ['the followed are', { followers_count: 3, following_count: undefined }],
  ])('leaves the row out, instead of showing a 0, when %s unknown', async (_which, counters) => {
    mockPublic = loaded(counters);

    await renderCard();

    expect(screen.queryByText(COUNTERS, { includeHiddenElements: true })).toBeNull();
  });

  it('leaves the row out while the profile loads', async () => {
    mockPublic = { data: undefined, isPending: true, isError: false, error: null };

    await renderCard();

    expect(screen.queryByText(COUNTERS, { includeHiddenElements: true })).toBeNull();
  });

  it('leaves the row out when the query fails', async () => {
    mockPublic = {
      data: undefined,
      isPending: false,
      isError: true,
      error: new AppError({ kind: 'http', code: 'INTERNAL_ERROR', retryable: true }),
      refetch: mockRefetch,
    };

    await renderCard();

    expect(screen.queryByText(COUNTERS, { includeHiddenElements: true })).toBeNull();
  });

  it('leaves the row out without connection, where the query is a network error: no false 0', async () => {
    mockPublic = {
      data: undefined,
      isPending: false,
      isError: true,
      error: new AppError({ kind: 'network', code: 'NETWORK_ERROR', retryable: true }),
      refetch: mockRefetch,
    };

    await renderCard();

    expect(screen.queryByText(COUNTERS, { includeHiddenElements: true })).toBeNull();
    // The follow button still tells the state from the persisted set (offline, TG-62 decision 5).
    expect(screen.getByRole('button', { name: 'Segueix Marta Vidal' })).toBeOnTheScreen();
  });
});

describe('UserQuickCard: loading and failing (TG-62)', () => {
  it('shows a quiet loading state with the name already known while the profile loads', async () => {
    mockPublic = { data: undefined, isPending: true, isError: false, error: null };

    await renderCard();

    expect(screen.getByLabelText('Carregant el perfil...')).toBeOnTheScreen();
    expect(within(sheet()).getByRole('header', { name: 'Marta Vidal' })).toBeOnTheScreen();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('does not show the loading state once the profile is there', async () => {
    await renderCard();

    expect(screen.queryByLabelText('Carregant el perfil...')).toBeNull();
  });

  describe('when it fails', () => {
    function fail(code: string, retryable: boolean) {
      mockPublic = {
        data: undefined,
        isPending: false,
        isError: true,
        error: new AppError({ kind: retryable ? 'network' : 'http', code, retryable }),
        refetch: mockRefetch,
      };
    }

    it('says why, in the text of the error code, as an alert, and keeps the name visible', async () => {
      fail('NETWORK_ERROR', true);

      await renderCard();

      expect(screen.getByRole('alert')).toHaveTextContent(
        'No hi ha connexió. Comprova la xarxa i torna-ho a provar.',
      );
      expect(within(sheet()).getByRole('header', { name: 'Marta Vidal' })).toBeOnTheScreen();
      expect(screen.queryByLabelText('Carregant el perfil...')).toBeNull();
    });

    it('offers to retry when the error is transient, and a press loads the profile again', async () => {
      fail('NETWORK_ERROR', true);
      await renderCard();

      await fireEvent.press(screen.getByRole('button', { name: 'Torna-ho a provar' }));

      expect(mockRefetch).toHaveBeenCalledTimes(1);
    });

    it('does not offer to retry when the error is final (the user does not exist any more)', async () => {
      fail('USER_NOT_FOUND', false);

      await renderCard();

      expect(screen.getByRole('alert')).toBeOnTheScreen();
      expect(screen.queryByRole('button', { name: 'Torna-ho a provar' })).toBeNull();
    });

    it('still can be closed', async () => {
      fail('NETWORK_ERROR', true);

      const onClose = await renderCard();
      await fireEvent.press(screen.getByRole('button', { name: 'Tanca' }));

      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('says an error that is not one of the app as the generic one', async () => {
      mockPublic = {
        data: undefined,
        isPending: false,
        isError: true,
        error: new Error('boom'),
        refetch: mockRefetch,
      };

      await renderCard();

      expect(screen.getByRole('alert')).toHaveTextContent(
        'Alguna cosa ha anat malament. Torna-ho a provar.',
      );
    });
  });
});

describe('UserQuickCard: languages (TG-62)', () => {
  it.each([
    ['es', 'Tarjeta de Marta Vidal', 'Ver perfil', 'Cerrar', '3 seguidores'],
    ['en', "Marta Vidal's card", 'View profile', 'Close', '3 followers'],
  ])('is written in %s', async (language, title, view, close, followers) => {
    await i18n.changeLanguage(language);

    await renderCard();

    expect(screen.getByLabelText(title)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: view })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: close })).toBeOnTheScreen();
    expect(screen.getByText(followers, { includeHiddenElements: true })).toBeOnTheScreen();
  });
});

describe('UserQuickCard: another user (TG-62)', () => {
  it('loads the profile of the new user and does not keep what the last one showed', async () => {
    const client = new QueryClient();
    client.setQueryData(currentUserKeys.me(), mockUserProfile);
    client.setQueryData(profileKeys.me(), mockUserProfile);
    const PAU = { id: '01a19288-a3f6-7576-a37b-8926ca81b9bb', name: 'Pau Soler' };
    const inside = (user: typeof MARTA) => (
      <SafeAreaProvider
        initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: NO_INSETS }}
      >
        <QueryClientProvider client={client}>
          <UserQuickCard user={user} onClose={jest.fn()} />
        </QueryClientProvider>
      </SafeAreaProvider>
    );
    const view = await render(inside(MARTA));

    await view.rerender(inside(PAU));

    expect(mockPublicUserCalls).toContain(PAU.id);
    expect(screen.getByLabelText('Targeta de Pau Soler')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Segueix Pau Soler' })).toBeOnTheScreen();
  });
});

// TG-62 (PR 4b, review of the PR). The names of the tokens are the ones the fix has to create.
const tokens = theme as unknown as {
  springs: { sheet: { damping: number; stiffness: number } };
  avatarSizes: { profile: number };
};

describe('UserQuickCard: safe areas (TG-62, review 1)', () => {
  /** The flattened style of the veil: the nearest ancestor of the sheet that pushes it to the bottom. */
  function veil() {
    let node = sheet().parent;
    while (node && StyleSheet.flatten(node.props.style)?.justifyContent !== 'flex-end') {
      node = node.parent;
    }
    return StyleSheet.flatten(node?.props.style) as Record<string, number | undefined>;
  }
  const padding = (side: 'Bottom' | 'Left' | 'Right') => {
    const style = veil();
    return style[`padding${side}`] ?? style.padding;
  };

  it('keeps the sheet above the home indicator: the bottom padding is the inset', async () => {
    await renderCard({ insets: { top: 47, left: 0, right: 0, bottom: 34 } });

    expect(padding('Bottom')).toBe(34);
  });

  it('keeps the usual margin when there is no inset at the bottom', async () => {
    await renderCard();

    expect(padding('Bottom')).toBe(spacing.md);
  });

  it('keeps the sheet clear of a notch or of the bars at the sides of a landscape phone', async () => {
    await renderCard({ insets: { top: 0, left: 44, right: 52, bottom: 0 } });

    expect(padding('Left')).toBeGreaterThanOrEqual(44);
    expect(padding('Right')).toBeGreaterThanOrEqual(52);
  });
});

describe('UserQuickCard: the toast is seen with the card open (TG-62, review 2)', () => {
  it('shows a toast inside the modal, which covers the one of the layout', async () => {
    await renderCard();

    await act(async () => {
      showToast("No s'ha pogut seguir");
    });

    expect(
      within(screen.getByTestId('user-quick-card-modal')).getByText("No s'ha pogut seguir"),
    ).toBeOnTheScreen();
  });

  it('does not show it twice with the card closed, with the host of the layout there', async () => {
    const client = new QueryClient();
    await render(
      <SafeAreaProvider
        initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: NO_INSETS }}
      >
        <QueryClientProvider client={client}>
          <ToastHost />
          <UserQuickCard user={null} onClose={jest.fn()} />
        </QueryClientProvider>
      </SafeAreaProvider>,
    );

    await act(async () => {
      showToast('Només una vegada');
    });

    expect(screen.getAllByText('Només una vegada')).toHaveLength(1);
  });
});

describe('UserQuickCard: a card taller than the window scrolls (TG-62, review 6)', () => {
  afterEach(() => {
    mockWindowHeight = 800;
  });

  const content = () => screen.getByTestId('user-quick-card-content');
  const maxHeight = () => StyleSheet.flatten(content().props.style).maxHeight as number;

  it('puts what the card says inside a scroll, with the name, the follow button and the actions', async () => {
    await renderCard();

    const inside = within(content());
    expect(inside.getByRole('header', { name: 'Marta Vidal' })).toBeOnTheScreen();
    expect(inside.getByRole('button', { name: 'Segueix Marta Vidal' })).toBeOnTheScreen();
    expect(inside.getByRole('button', { name: 'Veure perfil' })).toBeOnTheScreen();
    expect(inside.getByRole('button', { name: 'Tanca' })).toBeOnTheScreen();
  });

  it.each([400, 1000])(
    'limits its height to part of the window (%i), so a big text size does not push it out',
    async (height) => {
      mockWindowHeight = height;

      await renderCard();

      expect(maxHeight()).toBeGreaterThan(height / 4);
      expect(maxHeight()).toBeLessThan(height);
    },
  );
});

describe('UserQuickCard: a failure is read once (TG-62, review 8 and 9)', () => {
  it('does not offer to retry an error that is not one of the app, whatever it says about itself', async () => {
    mockPublic = {
      data: undefined,
      isPending: false,
      isError: true,
      error: Object.assign(new Error('boom'), { retryable: true }),
      refetch: mockRefetch,
    };

    await renderCard();

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Alguna cosa ha anat malament. Torna-ho a provar.',
    );
    expect(screen.queryByRole('button', { name: 'Torna-ho a provar' })).toBeNull();
  });

  it('leaves only «Tanca» when the user does not exist any more: there is nothing to follow nor to see', async () => {
    mockPublic = {
      data: undefined,
      isPending: false,
      isError: true,
      error: new AppError({ kind: 'http', code: 'USER_NOT_FOUND', retryable: false }),
      refetch: mockRefetch,
    };

    const onClose = await renderCard();

    expect(screen.getByRole('alert')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /^Segueix|^Deixa de seguir/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Veure perfil' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Tanca' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('UserQuickCard: how it rises (TG-62, review 10 and 11)', () => {
  afterEach(() => jest.restoreAllMocks());

  const translateY = () => {
    const style = StyleSheet.flatten(sheet().props.style) as {
      transform: { translateY: number }[];
    };
    return style.transform[0]?.translateY;
  };

  it('starts where it is with reduced motion: it does not rise', async () => {
    jest.spyOn(Reanimated, 'useReducedMotion').mockReturnValue(true);

    await renderCard();

    expect(translateY()).toBe(0);
  });

  it('starts a little lower otherwise, and rises', async () => {
    await renderCard();

    expect(translateY()).toBe(spacing.xl);
  });

  it('rises with the spring token of the sheets, not with a literal of its own', async () => {
    const withSpring = jest.spyOn(Reanimated, 'withSpring');

    await renderCard();

    expect(tokens.springs.sheet).toEqual({ damping: 18, stiffness: 180 });
    expect(withSpring.mock.calls[0]?.[1]).toBe(tokens.springs.sheet);
  });
});

describe('UserQuickCard: the size of the avatar (TG-62, review 12)', () => {
  it('has a token, the same as the one of the public profile', () => {
    expect(tokens.avatarSizes.profile).toBe(72);
  });

  it('is drawn with that size', async () => {
    await renderCard();

    const avatar = screen.getByTestId('user-quick-card-avatar', { includeHiddenElements: true });
    expect(StyleSheet.flatten(avatar.props.style).width).toBe(tokens.avatarSizes.profile);
  });
});
