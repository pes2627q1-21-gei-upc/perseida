import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { BottomTabBarHeightContext } from 'expo-router/tabs';
import { type StyleProp, StyleSheet, type ViewStyle } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import {
  jsonResponse,
  mockPublicUser,
  mockUserProfile,
  problemResponse,
} from '../../../../__mocks__/profile';
import { freezeUpdatedAt, setConnection, updatedAtText } from '../../../../__mocks__/updatedAt';
import i18n from '../../../shared/i18n';
import { readingMaxWidth, spacing } from '../../../shared/theme';
import { currentUserKeys } from '../../auth/hooks/useCurrentUser';
import * as tokenStorage from '../../auth/tokenStorage';
import { followKeys } from '../../follows/hooks/followKeys';
import { ProfileScreen } from '../components/ProfileScreen';

const mockReplace = jest.fn();
const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace, push: mockPush }),
}));

// SecureStore is native: an in-memory map stands in for the device storage (language dropdown).
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

// The achievement cards (TG-57) and the trophies (TG-59) load their own data and have their own
// tests: here they are stand-ins, so these tests only see the profile request.
jest.mock('../../achievements', () => {
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    AchievementProgressSection: () => <Text>achievement-progress-section</Text>,
    AchievementsSection: () => <Text>achievements-section</Text>,
  };
});

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

const validTokens = {
  accessToken: 'valid-acc-123',
  refreshToken: 'valid-ref-123',
};

let queryClient: QueryClient;

async function renderProfile() {
  return render(
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <QueryClientProvider client={queryClient}>
        <ProfileScreen />
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
}

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: {
      queries: { retryDelay: 0 },
    },
  });
  jest.spyOn(tokenStorage, 'getTokens').mockResolvedValue(validTokens);
});

afterEach(() => {
  queryClient.clear();
  jest.restoreAllMocks();
  mockReplace.mockClear();
  mockPush.mockClear();
});

describe('ProfileScreen notifications card (TG-74, TG-882)', () => {
  const card = () => screen.findByRole('button', { name: 'Notificacions' });

  beforeEach(() => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(mockUserProfile));
  });

  it('TG-74 opens the notification preferences from the «Notificacions» card', async () => {
    await renderProfile();

    await fireEvent.press(await card());

    expect(mockPush).toHaveBeenCalledWith('/notification-preferences');
  });

  it('TG-882 is a card with only its title, all of it pressable', async () => {
    await renderProfile();

    const pressable = await card();

    expect(within(pressable).getByText('Notificacions')).toBeOnTheScreen();
    expect(screen.queryByText('Tria què vols rebre i quan')).toBeNull();
    expect(pressable).toHaveStyle({ minHeight: 48 });
  });
});

describe('ProfileScreen theme selector (TG-947, TG-967)', () => {
  it('TG-947: the theme dropdown comes right below «Notificacions», closed', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(mockUserProfile));

    await renderProfile();

    await screen.findByRole('button', { name: 'Notificacions' });
    const row = screen.getByRole('button', { name: 'Tema' });
    expect(row.props.accessibilityState).toMatchObject({ expanded: false });
    expect(screen.queryByRole('radiogroup', { name: 'Tema' })).toBeNull();
    const tree = JSON.stringify(screen.toJSON());
    expect(tree.indexOf('"Notificacions"')).toBeLessThan(tree.indexOf('"Sistema"'));
    expect(tree.indexOf('"Sistema"')).toBeLessThan(tree.indexOf('logout-button'));
  });
});

describe('ProfileScreen outings card (TG-967)', () => {
  beforeEach(() => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(mockUserProfile));
  });

  it('TG-967: «Les meves sortides» is a card like «Notificacions» that opens /outings', async () => {
    await renderProfile();

    const card = await screen.findByRole('button', { name: 'Les meves sortides' });
    expect(card).toHaveStyle({ minHeight: 48 });
    // Same card as «Notificacions»: same shared component, so same style and no extra hint.
    const notifications = await screen.findByRole('button', { name: 'Notificacions' });
    expect(StyleSheet.flatten(card.props.style)).toEqual(
      StyleSheet.flatten(notifications.props.style),
    );
    expect(card.props.accessibilityHint).toBeUndefined();
    await fireEvent.press(card);

    expect(mockPush).toHaveBeenCalledWith('/outings');
  });

  it('TG-967: the card is above the badges gallery, and the old button above «Tanca sessió» is gone', async () => {
    await renderProfile();

    await screen.findByRole('button', { name: 'Les meves sortides' });
    expect(screen.getAllByRole('button', { name: 'Les meves sortides' })).toHaveLength(1);
    const tree = JSON.stringify(screen.toJSON());
    expect(tree.indexOf('"Les meves sortides"')).toBeLessThan(tree.indexOf('achievements-section'));
    expect(tree.indexOf('"Les meves sortides"')).toBeLessThan(tree.indexOf('"Notificacions"'));
    expect(tree.lastIndexOf('"Les meves sortides"')).toBeLessThan(
      tree.indexOf('achievements-section'),
    );
  });
});

describe('ProfileScreen actions (TG-863)', () => {
  it('TG-863: «Notificacions» and «Tanca la sessió» are apart, so they do not overlap', async () => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(async () => jsonResponse(mockUserProfile));

    await renderProfile();

    const actions = (await screen.findByTestId('logout-button')).parent!;
    const style = StyleSheet.flatten(actions.props.style as StyleProp<ViewStyle>);
    expect(style?.gap).toBeGreaterThan(0);
  });
});

describe('ProfileScreen (TG-385 #517)', () => {
  it('lets the content use the responsive reading width while keeping side gutters', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(mockUserProfile));

    await renderProfile();

    expect(screen.getByRole('header', { name: 'El teu perfil' }).parent!).toHaveStyle({
      width: '100%',
      maxWidth: readingMaxWidth,
    });
  });

  it('shows loading indicator while fetching profile', async () => {
    let resolveFetch!: (res: Response) => void;
    jest.spyOn(globalThis, 'fetch').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        }),
    );

    await renderProfile();

    expect(await screen.findByText('Carregant el perfil...')).toBeOnTheScreen();
    resolveFetch(jsonResponse(mockUserProfile));
  });

  it('announces the loading state to screen readers (WCAG 4.1.3)', async () => {
    let resolveFetch!: (res: Response) => void;
    jest.spyOn(globalThis, 'fetch').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        }),
    );

    await renderProfile();

    const loading = await screen.findByText('Carregant el perfil...');
    expect(loading.props.accessibilityLiveRegion).toBe('polite');
    resolveFetch(jsonResponse(mockUserProfile));
  });

  it('announces the error to screen readers as an alert (WCAG 4.1.3)', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => problemResponse(503, 'INTERNAL_ERROR'));

    await renderProfile();

    const alert = await screen.findByRole('alert');
    expect(alert.props.accessibilityLiveRegion).toBe('polite');
    expect(alert).toHaveTextContent(/.+/);
  });

  it('with an invalid sign-up date, still shows the profile and leaves out «member since»', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () =>
        jsonResponse({ ...mockUserProfile, created_at: 'not-a-date' }),
      );

    await renderProfile();

    expect(await screen.findByText('Àlex García')).toBeOnTheScreen();
    expect(screen.queryByText(/Membre des de/)).toBeNull();
  });

  it('renders user details when profile data is loaded successfully', async () => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(async () => jsonResponse(mockUserProfile));

    await renderProfile();

    await waitFor(() => {
      expect(screen.getByText('Àlex García')).toBeOnTheScreen();
    });
    expect(screen.getByRole('header', { name: 'El teu perfil' })).toBeOnTheScreen();
    expect(screen.getByText('alex@example.com')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: /tanca la sessió/i })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /torna-ho a provar/i })).not.toBeOnTheScreen();
  });

  it('renders the sign-up date in the active language (TG-385 criteri 3)', async () => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(async () => jsonResponse(mockUserProfile));

    await renderProfile();

    // CLDR changed «de 2026» to «del 2026» in Catalan: accept both so the ICU of Node/Hermes does not matter.
    expect(await screen.findByText(/^Membre des de 30 d.octubre del? 2026$/)).toBeOnTheScreen();
  });

  it('signs out from the profile: closes the server session, wipes the tokens and goes to /login (TG-385 criteri 3)', async () => {
    const clearTokens = jest.spyOn(tokenStorage, 'clearTokens').mockResolvedValue();
    const fetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input) =>
        String(input instanceof Request ? input.url : input).includes('/api/auth/logout')
          ? new Response(null, { status: 204 })
          : jsonResponse(mockUserProfile),
      );

    await renderProfile();
    await fireEvent.press(await screen.findByRole('button', { name: /tanca la sessió/i }));

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/login'));
    const logoutCall = fetchSpy.mock.calls.find(([input]) =>
      String(input instanceof Request ? input.url : input).includes('/api/auth/logout'),
    );
    expect(logoutCall).toBeDefined();
    expect(clearTokens).toHaveBeenCalled();
  });

  it('hides the decorative avatar from screen readers: the name is read right after it (TG-385 #520)', async () => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(async () => jsonResponse(mockUserProfile));

    await renderProfile();

    await screen.findByText('Àlex García');
    expect(screen.getByTestId('profile-avatar', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByTestId('profile-avatar')).not.toBeOnTheScreen();
  });

  it('shows the role of the user', async () => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(async () => jsonResponse(mockUserProfile));

    await renderProfile();

    expect(await screen.findByText('Observador')).toBeOnTheScreen();
  });

  it('TG-92 Criteri 3: the identity card has the language dropdown instead of the old language chip', async () => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(async () => jsonResponse(mockUserProfile));

    await renderProfile();

    expect(await screen.findByRole('button', { name: 'Idioma: CA, Català' })).toBeOnTheScreen();
    // Closed, the name of the language is not on the screen: the old chip would show it.
    expect(screen.queryByText('Català')).not.toBeOnTheScreen();
  });

  it('TG-92 Criteri 4: choosing a language in the profile changes the texts of the screen at once', async () => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(async () => jsonResponse(mockUserProfile));
    await renderProfile();

    await fireEvent.press(await screen.findByRole('button', { name: 'Idioma: CA, Català' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'English' }));

    expect(await screen.findByText('Stargazer')).toBeOnTheScreen();
    await i18n.changeLanguage('ca');
  });

  it('does not show the language dropdown while the profile is not loaded', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => problemResponse(503, 'DATABASE_UNAVAILABLE'));

    await renderProfile();

    await screen.findByRole('alert');
    expect(screen.queryByRole('button', { name: /^Idioma/ })).not.toBeOnTheScreen();
  });

  it.each([
    ['the initials of the name', { avatar_url: null }, 'ÀG'],
    [
      'the initials of a name with extra spaces',
      { avatar_url: null, display_name: '  àlex   garcía ' },
      'ÀG',
    ],
    ['a generic initial without name', { avatar_url: null, display_name: null }, 'U'],
  ])(
    'without a photo, the avatar shows %s (TG-385 criteri 3)',
    async (_case, overrides, initials) => {
      jest
        .spyOn(globalThis, 'fetch')
        .mockImplementation(async () => jsonResponse({ ...mockUserProfile, ...overrides }));

      await renderProfile();

      await screen.findByText('alex@example.com');
      expect(screen.getByText(initials, { includeHiddenElements: true })).toBeTruthy();
    },
  );

  it('shows the photo of the user when the avatar is a plain https URL', async () => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(async () => jsonResponse(mockUserProfile));

    await renderProfile();

    await screen.findByText('alex@example.com');
    const photo = screen.getByTestId('profile-avatar-image', { includeHiddenElements: true });
    expect(photo.props.source).toEqual({ uri: 'https://example.com/avatar.jpg' });
  });

  it.each([
    ['javascript:alert(1)'],
    ['http://example.com/avatar.jpg'],
    ['data:image/png;base64,AAAA'],
  ])(
    'never loads an unsafe avatar URL (%s): it shows the initials (ADR-0024)',
    async (avatarUrl) => {
      jest
        .spyOn(globalThis, 'fetch')
        .mockImplementation(async () =>
          jsonResponse({ ...mockUserProfile, avatar_url: avatarUrl }),
        );

      await renderProfile();

      await screen.findByText('alex@example.com');
      expect(
        screen.queryByTestId('profile-avatar-image', { includeHiddenElements: true }),
      ).not.toBeOnTheScreen();
      expect(screen.getByText('ÀG', { includeHiddenElements: true })).toBeTruthy();
    },
  );

  it('falls back to the initials when the photo fails to load', async () => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(async () => jsonResponse(mockUserProfile));

    await renderProfile();

    await screen.findByText('alex@example.com');
    await fireEvent(
      screen.getByTestId('profile-avatar-image', { includeHiddenElements: true }),
      'error',
    );
    expect(await screen.findByText('ÀG', { includeHiddenElements: true })).toBeTruthy();
  });

  it('without a profile name, the heading is the email and the email is not repeated', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => jsonResponse({ ...mockUserProfile, display_name: null }));

    await renderProfile();

    expect(await screen.findByRole('header', { name: 'alex@example.com' })).toBeOnTheScreen();
    expect(screen.getAllByText('alex@example.com')).toHaveLength(1);
  });

  it('keeps the end of the profile clear of the floating tab bar (TG-385 criteri 5)', async () => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(async () => jsonResponse(mockUserProfile));

    await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA}>
        <QueryClientProvider client={queryClient}>
          <BottomTabBarHeightContext.Provider value={83}>
            <ProfileScreen />
          </BottomTabBarHeightContext.Provider>
        </QueryClientProvider>
      </SafeAreaProvider>,
    );

    await screen.findByText('alex@example.com');
    expect(screen.getByTestId('profile-scroll').props.contentContainerStyle).toEqual(
      expect.arrayContaining([expect.objectContaining({ paddingBottom: 83 + spacing.lg })]),
    );
  });

  it('hides a role or a language the app cannot translate yet instead of showing the raw value', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () =>
        jsonResponse({ ...mockUserProfile, role: 'astronomer', preferred_language: 'fr' }),
      );

    await renderProfile();

    await screen.findByText('alex@example.com');
    expect(screen.queryByText('astronomer')).not.toBeOnTheScreen();
    // Nor the translation key, which is what i18next gives back for a text it does not have.
    expect(screen.queryByText('profile.role.astronomer')).not.toBeOnTheScreen();
    expect(screen.queryByText('fr')).not.toBeOnTheScreen();
  });

  it('TG-861: shows the badges but leaves the progress to «Fites», with no «coming soon» slot (TG-62)', async () => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(async () => jsonResponse(mockUserProfile));

    await renderProfile();

    await waitFor(() => {
      expect(screen.getByText('Àlex García')).toBeOnTheScreen();
    });

    expect(screen.queryByText('achievement-progress-section')).not.toBeOnTheScreen();
    expect(screen.queryByRole('header', { name: "Ratxa d'observació" })).not.toBeOnTheScreen();
    expect(screen.getByText('achievements-section')).toBeOnTheScreen();
    expect(screen.queryByText(/fites i assoliments/i)).not.toBeOnTheScreen();
    // The followers slot is real now (TG-62): no header of a slot and no «coming soon» badge.
    expect(screen.queryByRole('header', { name: 'Seguidors' })).not.toBeOnTheScreen();
    expect(screen.queryByText('Pròximament')).not.toBeOnTheScreen();
  });

  it('shows error card with retry button when API fails', async () => {
    const fetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementationOnce(async () => problemResponse(503, 'INTERNAL_ERROR'))
      .mockImplementationOnce(async () => problemResponse(503, 'INTERNAL_ERROR'))
      .mockImplementation(async () => jsonResponse(mockUserProfile));

    await renderProfile();

    const retryBtn = await screen.findByRole('button', { name: /torna-ho a provar/i });
    expect(retryBtn.props.accessibilityHint).toBe('Torna a carregar les dades del perfil');

    await fireEvent.press(retryBtn);

    await waitFor(() => {
      expect(screen.getByText('Àlex García')).toBeOnTheScreen();
    });
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });
});

describe('Profile: updated on (TG-66 #793, PR 5b)', () => {
  afterEach(async () => {
    await setConnection(true);
  });

  it('says offline when the data on screen was read', async () => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(async () => jsonResponse(mockUserProfile));
    const clock = freezeUpdatedAt();
    await renderProfile();
    await screen.findByText('Àlex García');
    clock.mockRestore();

    await setConnection(false);

    expect(screen.getByText(updatedAtText())).toBeOnTheScreen();
  });
});

describe('ProfileScreen followers and followed (TG-62 PR 5, task #748)', () => {
  const COUNTS = { followers: 7, following: 4 };

  /** The profile answers; the public profile of the user (where the counters come from) too. */
  function mockApi(counts: { followers_count: number; following_count: number } | 'never') {
    return jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const { pathname } = new URL((input as Request).url);
      if (pathname === '/api/users/me') return jsonResponse(mockUserProfile);
      if (counts === 'never') return new Promise<Response>(() => undefined);
      return jsonResponse({ ...mockPublicUser, id: mockUserProfile.id, ...counts });
    });
  }

  beforeEach(async () => {
    await i18n.changeLanguage('ca');
    queryClient.setQueryData(currentUserKeys.me(), mockUserProfile);
  });

  it('shows the real counters as two links: «7 seguidors» and «4 seguits»', async () => {
    queryClient.setQueryData(followKeys.counts(mockUserProfile.id), COUNTS);
    mockApi('never');

    await renderProfile();

    expect(await screen.findByRole('link', { name: /7 seguidors/ })).toBeOnTheScreen();
    expect(screen.getByRole('link', { name: /4 seguits/ })).toBeOnTheScreen();
  });

  it('reads the counters of the API when they are not known yet', async () => {
    mockApi({ followers_count: 12, following_count: 1 });

    await renderProfile();

    expect(await screen.findByRole('link', { name: /12 seguidors/ })).toBeOnTheScreen();
    expect(screen.getByRole('link', { name: /1 seguit(?!s)/ })).toBeOnTheScreen();
  });

  it('uses the singular for one, and shows a true zero as a zero', async () => {
    queryClient.setQueryData(followKeys.counts(mockUserProfile.id), { followers: 1, following: 0 });
    mockApi('never');

    await renderProfile();

    expect(await screen.findByRole('link', { name: /1 seguidor(?!s)/ })).toBeOnTheScreen();
    expect(screen.getByRole('link', { name: /0 seguits/ })).toBeOnTheScreen();
  });

  it('opens the list of followers of the user from the first link', async () => {
    queryClient.setQueryData(followKeys.counts(mockUserProfile.id), COUNTS);
    mockApi('never');
    await renderProfile();

    await fireEvent.press(await screen.findByRole('link', { name: /7 seguidors/ }));

    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/follows/[id]',
      params: { id: mockUserProfile.id, tab: 'followers' },
    });
  });

  it('opens the list of the followed of the user from the second link', async () => {
    queryClient.setQueryData(followKeys.counts(mockUserProfile.id), COUNTS);
    mockApi('never');
    await renderProfile();

    await fireEvent.press(await screen.findByRole('link', { name: /4 seguits/ }));

    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/follows/[id]',
      params: { id: mockUserProfile.id, tab: 'following' },
    });
  });

  it('never shows a false zero while the counters are not known', async () => {
    mockApi('never');

    await renderProfile();

    await screen.findByText('Àlex García');
    expect(screen.queryByText(/seguidor/)).not.toBeOnTheScreen();
    expect(screen.queryByText(/seguit/)).not.toBeOnTheScreen();
    expect(screen.queryByRole('link', { name: /seguid/ })).not.toBeOnTheScreen();
  });

  it('keeps showing the rest of the profile when the counters fail', async () => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const { pathname } = new URL((input as Request).url);
      return pathname === '/api/users/me'
        ? jsonResponse(mockUserProfile)
        : problemResponse(404, 'USER_NOT_FOUND');
    });

    await renderProfile();

    expect(await screen.findByText('Àlex García')).toBeOnTheScreen();
    await waitFor(() => expect(screen.queryByText(/seguidor/)).not.toBeOnTheScreen());
    expect(screen.queryByText('0 seguidors')).not.toBeOnTheScreen();
  });

  it('TG-863: the two links are in the identity card, between the name and the email', async () => {
    queryClient.setQueryData(followKeys.counts(mockUserProfile.id), COUNTS);
    mockApi('never');

    await renderProfile();
    await screen.findByRole('link', { name: /7 seguidors/ });

    const card = screen
      .getAllByTestId('glass-panel')
      .find((panel) => within(panel).queryByRole('header', { name: 'Àlex García' }))!;
    expect(within(card).getByRole('link', { name: /7 seguidors/ })).toBeOnTheScreen();
    expect(within(card).getByRole('link', { name: /4 seguits/ })).toBeOnTheScreen();

    const drawn = JSON.stringify(screen.toJSON());
    expect(drawn.indexOf('Àlex García')).toBeLessThan(drawn.indexOf('7 seguidors'));
    expect(drawn.indexOf('4 seguits')).toBeLessThan(drawn.indexOf('alex@example.com'));
  });

  it('speaks Spanish and English', async () => {
    queryClient.setQueryData(followKeys.counts(mockUserProfile.id), COUNTS);
    mockApi('never');
    await i18n.changeLanguage('es');
    const view = await renderProfile();
    expect(await screen.findByRole('link', { name: /7 seguidores/ })).toBeOnTheScreen();
    expect(screen.getByRole('link', { name: /4 seguidos/ })).toBeOnTheScreen();
    view.unmount();

    await i18n.changeLanguage('en');
    await renderProfile();
    expect(await screen.findByRole('link', { name: /7 followers/ })).toBeOnTheScreen();
    expect(screen.getByRole('link', { name: /4 following/ })).toBeOnTheScreen();
  });

  afterAll(() => i18n.changeLanguage('ca'));
});
