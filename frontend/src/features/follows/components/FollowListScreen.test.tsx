/**
 * TG-62 (PR 5, task #750): the screen of the followers and the followed of a user. What the
 * person and the screen reader get: the tabs, the rows (name that opens the quick card, follow
 * button), the pages that load at the end of the list and the states (loading, empty, error,
 * no connection). The network is simulated; the follow button and the quick card have their own
 * tests, so the state of the button and the card are stand-ins.
 */
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo, Platform } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { jsonResponse, mockUserProfile, problemResponse } from '../../../../__mocks__/profile';
import { setConnection } from '../../../../__mocks__/updatedAt';
import i18n from '../../../shared/i18n';
import { currentUserKeys } from '../../auth/hooks/useCurrentUser';
import { saveTokens } from '../../auth/tokenStorage';
import { FollowListScreen } from './FollowListScreen';

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});
jest.mock('../hooks/useFollowState', () => ({
  useFollowState: () => ({
    isFollowing: false,
    isPending: false,
    isBusy: false,
    toggle: jest.fn(),
  }),
}));
jest.mock('../haptics', () => ({ hapticSuccess: jest.fn() }));
const mockOpenUserCard = jest.fn();
jest.mock('./UserQuickCardProvider', () => ({
  useUserQuickCard: () => ({ openUserCard: mockOpenUserCard }),
}));

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

const ME = mockUserProfile.id;
const OWNER = 'owner-1';
const person = (id: string, name: string | null) => ({
  id,
  display_name: name,
  avatar_url: null,
  followed_at: '2026-12-01T10:00:00Z',
  is_following: false,
});
const MARTA = person('u-marta', 'Marta Vidal');
const PAU = person('u-pau', 'Pau Soler');
const LAIA = person('u-laia', 'Laia Roca');
const JOAN = person('u-joan', 'Joan Pons');

type Page = { items: ReturnType<typeof person>[]; next_cursor: string | null };
/** What the API answers per list and cursor ('' is the first page). */
let pages: Record<'followers' | 'following', Record<string, Page>>;
let fetchSpy: jest.SpyInstance;
let client: QueryClient;
const onBack = jest.fn();

const listRequests = (kind: string) =>
  fetchSpy.mock.calls
    .map(([input]) => new URL((input as Request).url))
    .filter((url) => url.pathname === `/api/users/${OWNER}/${kind}`)
    .map((url) => url.searchParams.get('cursor') ?? '');

async function renderScreen(
  props: Partial<{
    userId: string;
    initialTab: 'followers' | 'following';
    onTabChange: (tab: 'followers' | 'following') => void;
  }> = {},
) {
  return render(
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <QueryClientProvider client={client}>
        <FollowListScreen userId={OWNER} initialTab="followers" onBack={onBack} {...props} />
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
}

/** The end of the list is reached: what a scroll to the bottom does. */
async function reachEnd() {
  await fireEvent(screen.getByTestId('follow-list'), 'endReached');
}

beforeEach(async () => {
  jest.clearAllMocks();
  await i18n.changeLanguage('ca');
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  client.setQueryData(currentUserKeys.me(), mockUserProfile);
  pages = {
    followers: {
      '': { items: [MARTA, PAU], next_cursor: 'c2' },
      c2: { items: [LAIA], next_cursor: null },
    },
    following: { '': { items: [JOAN], next_cursor: null } },
  };
  fetchSpy = jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = new URL((input as Request).url);
    const kind = url.pathname.endsWith('/following') ? 'following' : 'followers';
    return jsonResponse(pages[kind][url.searchParams.get('cursor') ?? '']);
  });
});

afterEach(async () => {
  client.clear();
  jest.restoreAllMocks();
  await setConnection(true);
  onlineManager.setOnline(true);
});

describe('FollowListScreen: header and tabs (TG-62)', () => {
  it.each([
    ['followers', 'Seguidors'],
    ['following', 'Seguits'],
  ] as const)('the bar says «%s» for the tab %s', async (initialTab, title) => {
    await renderScreen({ initialTab });

    expect(screen.getByRole('header', { name: title })).toBeOnTheScreen();
  });

  it('offers the two tabs, with the one of the route selected', async () => {
    await renderScreen({ initialTab: 'following' });

    expect(screen.getByRole('tab', { name: 'Seguits' }).props.accessibilityState).toMatchObject({
      selected: true,
    });
    expect(screen.getByRole('tab', { name: 'Seguidors' }).props.accessibilityState).toMatchObject({
      selected: false,
    });
  });

  it('goes back from the bar', async () => {
    await renderScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Torna' }));

    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('changing the tab shows the other list, with the title and the selection of the tab', async () => {
    await renderScreen();
    await screen.findByText('Marta Vidal');

    await fireEvent.press(screen.getByRole('tab', { name: 'Seguits' }));

    expect(await screen.findByText('Joan Pons')).toBeOnTheScreen();
    expect(screen.queryByText('Marta Vidal')).not.toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Seguits' })).toBeOnTheScreen();
    expect(screen.getByRole('tab', { name: 'Seguits' }).props.accessibilityState).toMatchObject({
      selected: true,
    });
    expect(listRequests('following')).toEqual(['']);
  });

  it('keeps the state of the other tab: the pages already loaded are not asked again', async () => {
    await renderScreen();
    await screen.findByText('Marta Vidal');
    await reachEnd();
    await screen.findByText('Laia Roca');

    await fireEvent.press(screen.getByRole('tab', { name: 'Seguits' }));
    await screen.findByText('Joan Pons');
    await fireEvent.press(screen.getByRole('tab', { name: 'Seguidors' }));

    expect(await screen.findByText('Laia Roca')).toBeOnTheScreen();
    expect(screen.getByText('Marta Vidal')).toBeOnTheScreen();
    expect(listRequests('followers')).toEqual(['', 'c2']);
    expect(listRequests('following')).toEqual(['']);
  });
});

describe('FollowListScreen: rows (TG-62)', () => {
  it('shows a row per user, with their name, for the list of the user of the route', async () => {
    await renderScreen();

    expect(await screen.findByText('Marta Vidal')).toBeOnTheScreen();
    expect(screen.getByText('Pau Soler')).toBeOnTheScreen();
    expect(listRequests('followers')).toEqual(['']);
  });

  it('the name is a button that opens the quick card of that user', async () => {
    await renderScreen();

    await fireEvent.press(await screen.findByRole('button', { name: 'Pau Soler' }));

    expect(mockOpenUserCard).toHaveBeenCalledTimes(1);
    expect(mockOpenUserCard).toHaveBeenCalledWith(
      { id: PAU.id, name: 'Pau Soler' },
      expect.anything(),
    );
  });

  it('a user without a name is shown as «Usuari sense nom» and still opens the card', async () => {
    pages.followers[''] = { items: [person('u-x', null)], next_cursor: null };
    await renderScreen();

    await fireEvent.press(await screen.findByRole('button', { name: 'Usuari sense nom' }));

    expect(mockOpenUserCard).toHaveBeenCalledWith(
      { id: 'u-x', name: 'Usuari sense nom' },
      expect.anything(),
    );
  });

  it('each row has its follow button, named after the user', async () => {
    await renderScreen();

    expect(await screen.findByRole('button', { name: 'Segueix Marta Vidal' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Segueix Pau Soler' })).toBeOnTheScreen();
  });

  it('my own row has no follow button', async () => {
    pages.followers[''] = {
      items: [person(ME, 'Àlex García'), MARTA],
      next_cursor: null,
    };
    await renderScreen();

    await screen.findByText('Àlex García');
    expect(screen.getByRole('button', { name: 'Segueix Marta Vidal' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Segueix Àlex García' })).not.toBeOnTheScreen();
  });
});

describe('FollowListScreen: pages (TG-62)', () => {
  it('loads the next page with the cursor when the end of the list is reached, and adds it', async () => {
    await renderScreen();
    await screen.findByText('Marta Vidal');

    await reachEnd();

    expect(await screen.findByText('Laia Roca')).toBeOnTheScreen();
    expect(screen.getByText('Marta Vidal')).toBeOnTheScreen();
    expect(listRequests('followers')).toEqual(['', 'c2']);
  });

  it('does not ask again once the last page is loaded', async () => {
    await renderScreen();
    await screen.findByText('Marta Vidal');
    await reachEnd();
    await screen.findByText('Laia Roca');

    await reachEnd();
    await reachEnd();

    expect(listRequests('followers')).toEqual(['', 'c2']);
  });

  it('shows a loading indicator, with its text, while the next page arrives', async () => {
    await renderScreen();
    await screen.findByText('Marta Vidal');
    let release!: (response: Response) => void;
    fetchSpy.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    expect(screen.queryByLabelText('Carregant més usuaris')).not.toBeOnTheScreen();

    await reachEnd();

    expect(await screen.findByLabelText('Carregant més usuaris')).toBeOnTheScreen();
    expect(screen.getByText('Marta Vidal')).toBeOnTheScreen();

    release(jsonResponse(pages.followers.c2));
    expect(await screen.findByText('Laia Roca')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Carregant més usuaris')).not.toBeOnTheScreen();
  });

  it('does not ask twice for the same page while it is arriving', async () => {
    await renderScreen();
    await screen.findByText('Marta Vidal');
    fetchSpy.mockImplementationOnce(() => new Promise(() => undefined));

    await reachEnd();
    await reachEnd();
    await reachEnd();

    expect(listRequests('followers')).toEqual(['', 'c2']);
  });
});

describe('FollowListScreen: the foot of the list (TG-62, review fixes 1, 2 and 5)', () => {
  /** The pages answer as in `pages`, except the second one (cursor c2), which `answerC2` decides. */
  function failPageTwoWith(answerC2: () => Response) {
    fetchSpy.mockImplementation(async (input) => {
      const url = new URL((input as Request).url);
      const cursor = url.searchParams.get('cursor') ?? '';
      return cursor === 'c2' ? answerC2() : jsonResponse(pages.followers['']);
    });
  }

  it('a transient failure of the next page keeps the rows and retries from the foot (fix 1)', async () => {
    let failing = true;
    failPageTwoWith(() =>
      failing ? problemResponse(503, 'INTERNAL_ERROR') : jsonResponse(pages.followers.c2),
    );
    await renderScreen();
    await screen.findByText('Marta Vidal');

    await reachEnd();

    const retry = await screen.findByRole('button', { name: /torna-ho a provar/i });
    expect(screen.getByText('Marta Vidal')).toBeOnTheScreen();
    expect(screen.getByText('Pau Soler')).toBeOnTheScreen();
    expect(screen.getByRole('alert')).toBeOnTheScreen();
    failing = false;
    await fireEvent.press(retry);

    expect(await screen.findByText('Laia Roca')).toBeOnTheScreen();
    expect(screen.getByText('Marta Vidal')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /torna-ho a provar/i })).not.toBeOnTheScreen();
    expect(screen.queryByRole('alert')).not.toBeOnTheScreen();
    expect(listRequests('followers').filter((cursor) => cursor === '')).toHaveLength(1);
  });

  it('a final failure of the next page keeps the rows, says it and has no retry button (fix 1)', async () => {
    failPageTwoWith(() => problemResponse(422, 'INVALID_FOLLOW_CURSOR'));
    await renderScreen();
    await screen.findByText('Marta Vidal');

    await reachEnd();

    expect(await screen.findByRole('alert')).toBeOnTheScreen();
    expect(screen.getByText('Marta Vidal')).toBeOnTheScreen();
    expect(screen.getByText('Pau Soler')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /torna-ho a provar/i })).not.toBeOnTheScreen();
  });

  it('without connection at the end of the list it says the lists need one, and keeps the rows (fix 2)', async () => {
    await renderScreen();
    await screen.findByText('Marta Vidal');
    await setConnection(false);

    await reachEnd();

    expect(
      await screen.findByText('Les llistes de seguidors i seguits necessiten connexió.'),
    ).toBeOnTheScreen();
    expect(screen.getByText('Marta Vidal')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Carregant més usuaris')).not.toBeOnTheScreen();
  });

  it('the page that waited for the connection arrives when it comes back, and the message goes (fix 2)', async () => {
    await renderScreen();
    await screen.findByText('Marta Vidal');
    await setConnection(false);
    await reachEnd();
    await screen.findByText('Les llistes de seguidors i seguits necessiten connexió.');

    await setConnection(true);

    expect(await screen.findByText('Laia Roca')).toBeOnTheScreen();
    expect(
      screen.queryByText('Les llistes de seguidors i seguits necessiten connexió.'),
    ).not.toBeOnTheScreen();
  });

  it('the loading indicator of the foot is a progressbar with its name, like the one of StatusPanel (fix 5)', async () => {
    await renderScreen();
    await screen.findByText('Marta Vidal');
    fetchSpy.mockImplementationOnce(() => new Promise(() => undefined));

    await reachEnd();

    expect(
      await screen.findByRole('progressbar', { name: 'Carregant més usuaris' }),
    ).toBeOnTheScreen();
  });
});

describe('FollowListScreen: states (TG-62)', () => {
  it('shows a loading indicator while the first page arrives, and no rows', async () => {
    fetchSpy.mockImplementation(() => new Promise(() => undefined));

    await renderScreen();

    expect(await screen.findByRole('progressbar')).toBeOnTheScreen();
    expect(screen.queryByRole('link')).not.toBeOnTheScreen();
  });

  it.each([
    ['followers', 'Encara no hi ha seguidors'],
    ['following', 'Aquest usuari encara no segueix ningú'],
  ] as const)('says «%s» is empty for another user', async (initialTab, text) => {
    pages = {
      followers: { '': { items: [], next_cursor: null } },
      following: { '': { items: [], next_cursor: null } },
    };

    await renderScreen({ initialTab });

    expect(await screen.findByText(text)).toBeOnTheScreen();
  });

  it.each([
    ['followers', 'Encara no tens seguidors'],
    ['following', 'Encara no segueixes ningú'],
  ] as const)(
    'says it in the second person when the empty list is mine (%s)',
    async (initialTab, text) => {
      pages = {
        followers: { '': { items: [], next_cursor: null } },
        following: { '': { items: [], next_cursor: null } },
      };
      fetchSpy.mockImplementation(async (input) => {
        const url = new URL((input as Request).url);
        return jsonResponse(
          pages[url.pathname.endsWith('/following') ? 'following' : 'followers'][''],
        );
      });

      await renderScreen({ userId: ME, initialTab });

      expect(await screen.findByText(text)).toBeOnTheScreen();
    },
  );

  it('shows the error with a retry button, and the list after retrying', async () => {
    let failing = true;
    fetchSpy.mockImplementation(async () =>
      failing ? problemResponse(503, 'INTERNAL_ERROR') : jsonResponse(pages.followers['']),
    );
    await renderScreen();

    const retry = await screen.findByRole('button', { name: /torna-ho a provar/i });
    expect(screen.queryByRole('link')).not.toBeOnTheScreen();
    failing = false;
    await fireEvent.press(retry);

    expect(await screen.findByText('Marta Vidal')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /torna-ho a provar/i })).not.toBeOnTheScreen();
  });

  it('a final error (the user does not exist) shows its message and no retry button', async () => {
    fetchSpy.mockImplementation(async () => problemResponse(404, 'USER_NOT_FOUND'));

    await renderScreen();

    await waitFor(() => expect(screen.getByRole('alert')).toBeOnTheScreen());
    expect(screen.queryByRole('button', { name: /torna-ho a provar/i })).not.toBeOnTheScreen();
    expect(screen.queryByText('Encara no hi ha seguidors')).not.toBeOnTheScreen();
  });

  it('without connection it says the lists need one: no spinner, no empty list, no raw error', async () => {
    await setConnection(false);

    await renderScreen();

    expect(
      await screen.findByText('Les llistes de seguidors i seguits necessiten connexió.'),
    ).toBeOnTheScreen();
    expect(screen.queryByRole('progressbar')).not.toBeOnTheScreen();
    expect(screen.queryByText('Encara no hi ha seguidors')).not.toBeOnTheScreen();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('recovers when the connection comes back', async () => {
    await setConnection(false);
    await renderScreen();
    await screen.findByText('Les llistes de seguidors i seguits necessiten connexió.');

    await setConnection(true);

    // The query that waited for the connection goes by itself: nobody has to press anything.
    expect(await screen.findByText('Marta Vidal')).toBeOnTheScreen();
    expect(
      screen.queryByText('Les llistes de seguidors i seguits necessiten connexió.'),
    ).not.toBeOnTheScreen();
  });
});

describe('FollowListScreen: announcements and names (TG-62, review fixes 6, 7 and 12)', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('iOS is told about the empty list, as StatusPanel does with its messages (fix 6)', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    pages.followers[''] = { items: [], next_cursor: null };

    await renderScreen();

    expect(await screen.findByText('Encara no hi ha seguidors')).toBeOnTheScreen();
    expect(announce).toHaveBeenCalledWith('Encara no hi ha seguidors');
  });

  it('iOS is told that the lists need a connection (fix 6)', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    await setConnection(false);

    await renderScreen();

    await screen.findByText('Les llistes de seguidors i seguits necessiten connexió.');
    expect(announce).toHaveBeenCalledWith(
      'Les llistes de seguidors i seguits necessiten connexió.',
    );
  });

  it('Android does not get an explicit announcement: its live region says it (fix 6)', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    pages.followers[''] = { items: [], next_cursor: null };

    await renderScreen();

    await screen.findByText('Encara no hi ha seguidors');
    expect(announce).not.toHaveBeenCalled();
  });

  it('the list is named after its tab, so the tab it belongs to is known (fix 7)', async () => {
    await renderScreen();
    // By label: a list must not be `accessible` (it would hide its rows from a screen reader), and
    // `getByRole` only finds accessible elements.
    const followers = await screen.findByLabelText('Llista de seguidors');
    expect(followers.props.accessibilityRole).toBe('list');

    await fireEvent.press(screen.getByRole('tab', { name: 'Seguits' }));

    const following = await screen.findByLabelText('Llista de seguits');
    expect(following.props.accessibilityRole).toBe('list');
    expect(screen.queryByLabelText('Llista de seguidors')).not.toBeOnTheScreen();
  });

  it('tells the route which tab was chosen, so the address says it (fix 12)', async () => {
    const onTabChange = jest.fn();
    await renderScreen({ onTabChange });
    await screen.findByText('Marta Vidal');
    expect(onTabChange).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('tab', { name: 'Seguits' }));
    await screen.findByText('Joan Pons');
    await fireEvent.press(screen.getByRole('tab', { name: 'Seguidors' }));

    expect(onTabChange.mock.calls).toEqual([['following'], ['followers']]);
  });
});

describe('FollowListScreen: languages (TG-62)', () => {
  it('speaks Spanish and English', async () => {
    await i18n.changeLanguage('es');
    const view = await renderScreen({ initialTab: 'following' });
    expect(screen.getByRole('header', { name: 'Seguidos' })).toBeOnTheScreen();
    view.unmount();

    await i18n.changeLanguage('en');
    await renderScreen({ initialTab: 'following' });
    expect(screen.getByRole('header', { name: 'Following' })).toBeOnTheScreen();
  });

  afterAll(() => i18n.changeLanguage('ca'));
});
