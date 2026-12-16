import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { mockPublicUser, mockUserProfile } from '../../../../__mocks__/profile';
import { AppError } from '../../../shared/errors';
import i18n from '../../../shared/i18n';
import { touch } from '../../../shared/theme';
import { currentUserKeys } from '../../auth/hooks/useCurrentUser';
import { PublicProfileScreen } from '../components/PublicProfileScreen';

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

const mockRefetch = jest.fn();
const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
}));
const mockOpen = jest.fn();
let mockPublic: Record<string, unknown>;
let mockMe: Record<string, unknown>;
let mockOpening: { isPending: boolean };

jest.mock('../hooks/usePublicUser', () => ({
  usePublicUser: () => mockPublic,
}));
jest.mock('../hooks/useUserProfile', () => ({
  useUserProfile: () => mockMe,
}));
// The follow button has its own tests; here it is the one of the real component over a stand-in state.
const mockFollowTargets: { id: string; displayName: string }[] = [];
jest.mock('../../follows/hooks/useFollowState', () => ({
  useFollowState: (target: { id: string; displayName: string }) => {
    mockFollowTargets.push(target);
    return {
      isFollowing: false,
      isPending: false,
      isBusy: false,
      toggle: jest.fn(),
    };
  },
}));
jest.mock('../../direct-chat/hooks/useDirectChat', () => ({
  useOpenConversation: () => ({ mutateAsync: mockOpen, ...mockOpening }),
}));

const onBack = jest.fn();
const onOpenConversation = jest.fn();

async function renderScreen(userId = mockPublicUser.id) {
  const client = new QueryClient();
  // The follow button reads who is signed in, from whichever of the two caches.
  if (mockMe.data) {
    client.setQueryData(currentUserKeys.me(), mockMe.data);
    client.setQueryData(['profile', 'me'], mockMe.data);
  }
  return render(
    <QueryClientProvider client={client}>
      <SafeAreaProvider initialMetrics={SAFE_AREA}>
        <PublicProfileScreen
          userId={userId}
          onBack={onBack}
          onOpenConversation={onOpenConversation}
        />
      </SafeAreaProvider>
    </QueryClientProvider>,
  );
}

beforeEach(async () => {
  jest.clearAllMocks();
  await i18n.changeLanguage('ca');
  mockPublic = { data: mockPublicUser, isPending: false, isError: false, error: null };
  mockMe = { data: mockUserProfile, isPending: false };
  mockOpening = { isPending: false };
  mockOpen.mockResolvedValue({ id: 'conv-1' });
});

describe('PublicProfileScreen: what is shown (TG-669 criterion 2)', () => {
  it('names the screen and the user with headers', async () => {
    await renderScreen();

    expect(screen.getByRole('header', { name: 'Perfil' })).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Marta Vidal' })).toBeOnTheScreen();
  });

  it('shows since when the user is a member', async () => {
    await renderScreen();

    expect(screen.getByText(/^Membre des de 14 de març de(l)? 2026$/)).toBeOnTheScreen();
  });

  it('shows the picture if the avatar is a plain https link', async () => {
    await renderScreen();

    const photo = screen.getByTestId('public-profile-avatar-image', {
      includeHiddenElements: true,
    });
    expect(photo.props.source).toEqual({ uri: 'https://example.com/marta.jpg' });
  });

  it.each([
    ['it is not https', 'http://example.com/a.jpg'],
    ['it is javascript:', 'javascript:alert(1)'],
    ['there is none', null],
  ])('shows the initial instead of the picture when %s', async (_why, avatar) => {
    mockPublic = { ...mockPublic, data: { ...mockPublicUser, avatar_url: avatar } };

    await renderScreen();

    expect(
      screen.queryByTestId('public-profile-avatar-image', { includeHiddenElements: true }),
    ).toBeNull();
    expect(screen.getByText('M', { includeHiddenElements: true })).toBeOnTheScreen();
  });

  it('falls back to the initial if the picture does not load', async () => {
    await renderScreen();

    await fireEvent(
      screen.getByTestId('public-profile-avatar-image', { includeHiddenElements: true }),
      'error',
    );

    expect(
      screen.queryByTestId('public-profile-avatar-image', { includeHiddenElements: true }),
    ).toBeNull();
    expect(screen.getByText('M', { includeHiddenElements: true })).toBeOnTheScreen();
  });

  it('hides the decorative avatar from screen readers: the name says it all (WCAG 1.1.1)', async () => {
    await renderScreen();

    expect(screen.queryByTestId('public-profile-avatar')).not.toBeOnTheScreen();
    expect(
      screen.getByTestId('public-profile-avatar', { includeHiddenElements: true }),
    ).toBeTruthy();
  });

  it('names a user without a display name, never by an id or an email', async () => {
    mockPublic = {
      ...mockPublic,
      data: { ...mockPublicUser, display_name: null, avatar_url: null },
    };

    await renderScreen();

    expect(screen.getByRole('header', { name: 'Usuari sense nom' })).toBeOnTheScreen();
    expect(screen.getByText('?', { includeHiddenElements: true })).toBeOnTheScreen();
    expect(screen.queryByText(mockPublicUser.id)).toBeNull();
  });

  it('leaves out the member line when the date is not valid', async () => {
    mockPublic = { ...mockPublic, data: { ...mockPublicUser, created_at: 'nope' } };

    await renderScreen();

    expect(screen.queryByText(/Membre des de/)).toBeNull();
  });

  it('goes back with the back button of the bar', async () => {
    await renderScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Torna' }));

    expect(onBack).toHaveBeenCalledTimes(1);
  });
});

describe('PublicProfileScreen: states (TG-669 criterion 4)', () => {
  it('shows a spinner with its label while the profile loads', async () => {
    mockPublic = { data: undefined, isPending: true, isError: false, error: null };

    await renderScreen();

    expect(screen.getByLabelText('Carregant el perfil...')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Enviar missatge' })).toBeNull();
  });

  it('says a missing user is not found, as an alert and with no retry', async () => {
    mockPublic = {
      data: undefined,
      isPending: false,
      isError: true,
      error: new AppError({ kind: 'http', code: 'USER_NOT_FOUND', status: 404, retryable: false }),
    };

    await renderScreen();

    expect(screen.getByRole('alert')).toHaveTextContent('No hem trobat aquest usuari.');
    expect(screen.queryByRole('button', { name: 'Torna-ho a provar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Enviar missatge' })).toBeNull();
  });

  it('offers to retry a transient failure', async () => {
    mockPublic = {
      data: undefined,
      isPending: false,
      isError: true,
      error: new AppError({ kind: 'network', code: 'NETWORK_ERROR', retryable: true }),
      refetch: mockRefetch,
    };

    await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Torna-ho a provar' }));

    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });
});

describe('PublicProfileScreen: error details (TG-669 criterion 4)', () => {
  it('says what the retry button does, in the words of the profile', async () => {
    mockPublic = {
      data: undefined,
      isPending: false,
      isError: true,
      error: new AppError({ kind: 'network', code: 'NETWORK_ERROR', retryable: true }),
      refetch: mockRefetch,
    };

    await renderScreen();

    const retry = screen.getByRole('button', { name: 'Torna-ho a provar' });
    expect(retry.props.accessibilityHint).toBe('Torna a carregar les dades del perfil');
  });

  it('falls back to the generic error, with no retry, for a failure that is not an AppError', async () => {
    mockPublic = {
      data: undefined,
      isPending: false,
      isError: true,
      error: null,
      refetch: mockRefetch,
    };

    await renderScreen();

    expect(screen.getByRole('alert')).toHaveTextContent(i18n.t('errors.INTERNAL_ERROR'));
    expect(screen.queryByRole('button', { name: 'Torna-ho a provar' })).toBeNull();
  });
});

describe('PublicProfileScreen: layout that follows the device', () => {
  /** Closest ancestor whose flattened style has the property. */
  function styleOfAncestor(
    node: ReturnType<typeof screen.getByTestId>,
    prop: 'style' | 'contentContainerStyle',
    key: string,
  ) {
    let current = node.parent;
    while (current) {
      const value = (
        StyleSheet.flatten(current.props[prop]) as Record<string, unknown> | undefined
      )?.[key];
      if (value !== undefined) return value;
      current = current.parent;
    }
    return undefined;
  }

  it('starts the content under the floating bar, wherever the bar ends', async () => {
    await renderScreen();

    await fireEvent(screen.getByTestId('public-profile-top-bar'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 12, width: 390, height: 56 } },
    });

    const avatar = screen.getByTestId('public-profile-avatar', { includeHiddenElements: true });
    expect(styleOfAncestor(avatar, 'style', 'paddingTop')).toBe(68);
  });

  it('leaves room under the content for the home indicator', async () => {
    await render(
      <QueryClientProvider client={new QueryClient()}>
        <SafeAreaProvider
          initialMetrics={{ ...SAFE_AREA, insets: { ...SAFE_AREA.insets, bottom: 34 } }}
        >
          <PublicProfileScreen
            userId={mockPublicUser.id}
            onBack={onBack}
            onOpenConversation={onOpenConversation}
          />
        </SafeAreaProvider>
      </QueryClientProvider>,
    );

    const avatar = screen.getByTestId('public-profile-avatar', { includeHiddenElements: true });
    // theme.spacing.lg (24) on top of the inset
    expect(styleOfAncestor(avatar, 'contentContainerStyle', 'paddingBottom')).toBe(34 + 24);
  });
});

describe('PublicProfileScreen: send a message (TG-669 criterion 3)', () => {
  it('offers «Enviar missatge» with a hint that names the user', async () => {
    await renderScreen();

    const button = screen.getByRole('button', { name: 'Enviar missatge' });
    expect(button.props.accessibilityHint).toBe('Obre la conversa privada amb Marta Vidal');
  });

  it('opens or creates the conversation with that user and goes to it', async () => {
    await renderScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Enviar missatge' }));

    await waitFor(() => expect(onOpenConversation).toHaveBeenCalledWith('conv-1'));
    expect(mockOpen).toHaveBeenCalledWith(mockPublicUser.id);
  });

  it('is not offered on my own profile', async () => {
    mockMe = { data: { ...mockUserProfile, id: mockPublicUser.id }, isPending: false };

    await renderScreen();

    expect(screen.getByRole('header', { name: 'Marta Vidal' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Enviar missatge' })).toBeNull();
  });

  it('is not offered until it is known whose profile it is', async () => {
    mockMe = { data: undefined, isPending: true };

    await renderScreen();

    expect(screen.queryByRole('button', { name: 'Enviar missatge' })).toBeNull();
  });

  it('is busy, and ignores taps, while the conversation opens', async () => {
    mockOpening = { isPending: true };

    await renderScreen();

    const button = screen.getByRole('button', { name: 'Enviar missatge' });
    expect(button).toBeBusy();
    await fireEvent.press(button);
    expect(mockOpen).not.toHaveBeenCalled();
  });

  it('says why it failed, as an alert, and does not navigate', async () => {
    mockOpen.mockRejectedValue(
      new AppError({ kind: 'http', code: 'USER_NOT_FOUND', status: 404, retryable: false }),
    );

    await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar missatge' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('No hem trobat aquest usuari.');
    expect(onOpenConversation).not.toHaveBeenCalled();
  });

  it('clears the old failure when it is tried again', async () => {
    mockOpen
      .mockRejectedValueOnce(
        new AppError({ kind: 'http', code: 'USER_NOT_FOUND', status: 404, retryable: false }),
      )
      .mockResolvedValueOnce({ id: 'conv-2' });

    await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar missatge' }));
    await screen.findByRole('alert');
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar missatge' }));

    await waitFor(() => expect(onOpenConversation).toHaveBeenCalledWith('conv-2'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('falls back to a generic message for an error that is not an AppError', async () => {
    mockOpen.mockRejectedValue(new Error('boom'));

    await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar missatge' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(i18n.t('errors.INTERNAL_ERROR'));
  });
});

describe('PublicProfileScreen: languages', () => {
  it.each([
    ['es', 'Enviar mensaje'],
    ['en', 'Send message'],
  ])('shows the button in %s', async (language, label) => {
    await i18n.changeLanguage(language);

    await renderScreen();

    expect(screen.getByRole('button', { name: label })).toBeOnTheScreen();
  });
});

describe('PublicProfileScreen: follow (TG-62, PR 4a)', () => {
  beforeEach(() => {
    mockFollowTargets.length = 0;
  });

  it('gives the button the real display name, so the outbox never stores a translated text', async () => {
    await renderScreen();

    expect(mockFollowTargets.at(-1)).toEqual({
      id: mockPublicUser.id,
      displayName: mockPublicUser.display_name,
    });
  });

  it('gives it an empty name, not «Usuari sense nom», when the user has none', async () => {
    mockPublic = {
      ...mockPublic,
      data: { ...mockPublicUser, display_name: null, avatar_url: null },
    };

    await renderScreen();

    expect(mockFollowTargets.at(-1)?.displayName).toBe('');
  });

  it('offers «Segueix» before «Enviar missatge»', async () => {
    await renderScreen();

    const names = screen
      .getAllByRole('button')
      .map((button) => button.props.accessibilityLabel as string);
    const follow = names.indexOf('Segueix Marta Vidal');
    const message = names.indexOf('Enviar missatge');
    expect(follow).toBeGreaterThanOrEqual(0);
    expect(message).toBeGreaterThan(follow);
  });

  it('is not offered on my own profile', async () => {
    mockMe = { data: { ...mockUserProfile, id: mockPublicUser.id }, isPending: false };

    await renderScreen();

    expect(screen.getByRole('header', { name: 'Marta Vidal' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /^Segueix/ })).toBeNull();
  });

  it('is not offered until it is known whose profile it is', async () => {
    mockMe = { data: undefined, isPending: true };

    await renderScreen();

    expect(screen.queryByRole('button', { name: /^Segueix/ })).toBeNull();
  });

  it('is not offered while the profile loads or fails', async () => {
    mockPublic = { data: undefined, isPending: true, isError: false, error: null };

    await renderScreen();

    expect(screen.queryByRole('button', { name: /^Segueix/ })).toBeNull();
  });
});

describe('PublicProfileScreen: follow counters (TG-62, PR 4a)', () => {
  it('shows the followers and the followed under the name, as two links', async () => {
    await renderScreen();

    expect(screen.getByRole('link', { name: '3 seguidors' })).toBeOnTheScreen();
    expect(screen.getByRole('link', { name: '2 seguits' })).toBeOnTheScreen();
  });

  it('opens the list of followers of that user from the first link (TG-62 fix 4)', async () => {
    await renderScreen();

    await fireEvent.press(screen.getByRole('link', { name: '3 seguidors' }));

    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/follows/[id]',
      params: { id: mockPublicUser.id, tab: 'followers' },
    });
  });

  it('opens the list of the followed of that user from the second link (TG-62 fix 4)', async () => {
    await renderScreen();

    await fireEvent.press(screen.getByRole('link', { name: '2 seguits' }));

    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/follows/[id]',
      params: { id: mockPublicUser.id, tab: 'following' },
    });
  });

  it('each link is underlined (not told apart by colour alone) and as tall as touch.min', async () => {
    await renderScreen();

    for (const name of ['3 seguidors', '2 seguits']) {
      const link = screen.getByRole('link', { name });
      expect(StyleSheet.flatten(link.props.style).minHeight).toBeGreaterThanOrEqual(touch.min);
      expect(
        StyleSheet.flatten(screen.getByText(name, { includeHiddenElements: true }).props.style)
          .textDecorationLine,
      ).toBe('underline');
    }
  });

  it.each([
    [0, 0, '0 seguidors', '0 seguits'],
    [1, 1, '1 seguidor', '1 seguit'],
    [2, 5, '2 seguidors', '5 seguits'],
  ])('uses the plural of %i followers and %i followed', async (followers, following, a, b) => {
    mockPublic = {
      ...mockPublic,
      data: { ...mockPublicUser, followers_count: followers, following_count: following },
    };

    await renderScreen();

    expect(screen.getByText(a, { includeHiddenElements: true })).toBeOnTheScreen();
    expect(screen.getByText(b, { includeHiddenElements: true })).toBeOnTheScreen();
  });

  it('leaves the row out, instead of showing 0, when the counters are not known', async () => {
    mockPublic = {
      ...mockPublic,
      data: { ...mockPublicUser, followers_count: undefined, following_count: undefined },
    };

    await renderScreen();

    expect(screen.queryByText(/seguidor/, { includeHiddenElements: true })).toBeNull();
    expect(screen.queryByText(/seguit/, { includeHiddenElements: true })).toBeNull();
  });

  it.each([
    ['followers', { followers_count: undefined, following_count: 2 }],
    ['followed', { followers_count: 3, following_count: undefined }],
  ])('leaves the row out when only the %s counter is unknown', async (_which, counters) => {
    mockPublic = { ...mockPublic, data: { ...mockPublicUser, ...counters } };

    await renderScreen();

    expect(screen.queryByText(/seguidor/, { includeHiddenElements: true })).toBeNull();
    expect(screen.queryByText(/seguit/, { includeHiddenElements: true })).toBeNull();
  });

  it('leaves the row out when the query fails', async () => {
    mockPublic = {
      data: undefined,
      isPending: false,
      isError: true,
      error: new AppError({ kind: 'network', code: 'NETWORK_ERROR', retryable: true }),
    };

    await renderScreen();

    expect(screen.queryByText(/seguidor/, { includeHiddenElements: true })).toBeNull();
    expect(screen.queryByRole('link', { name: /seguid/ })).toBeNull();
  });

  it.each([
    ['es', '3 seguidores', '2 seguidos'],
    ['en', '3 followers', '2 following'],
  ])('is written in %s', async (language, followers, following) => {
    await i18n.changeLanguage(language);

    await renderScreen();

    expect(screen.getByText(followers, { includeHiddenElements: true })).toBeOnTheScreen();
    expect(screen.getByText(following, { includeHiddenElements: true })).toBeOnTheScreen();
  });
});
