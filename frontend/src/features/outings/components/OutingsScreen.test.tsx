import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { myOuting, otherOuting, outingPage } from '../../../../__mocks__/outings';
import { pendingResponses } from '../../../../__mocks__/pendingResponses';
import { freezeUpdatedAt, setConnection, updatedAtText } from '../../../../__mocks__/updatedAt';
import { colors } from '../../../shared/theme/colors';
import { saveTokens } from '../../auth/tokenStorage';
import { OutingsScreen } from './OutingsScreen';

const mockRouter = {
  back: jest.fn(),
  canGoBack: jest.fn(() => true),
  push: jest.fn(),
  replace: jest.fn(),
};
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
// Who is signed in has its own tests; here it must not take one of the requests of the list.
let mockMeId = 'me';
jest.mock('../../auth/hooks/useCurrentUser', () => ({
  useCurrentUser: () => ({ data: { id: mockMeId } }),
}));

// SecureStore is native: an in-memory store stands in for the device keychain.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

let client: QueryClient;
let fetchSpy: jest.SpyInstance;
const pending = pendingResponses();

function requestsTo(path: string) {
  return fetchSpy.mock.calls
    .map(([input]) => input as Request)
    .filter((request) => new URL(request.url).pathname === path);
}

/** The events of the rows (their titles) answer a list; everything else, the given page. */
function answerWith(page: () => Promise<Response> | Response) {
  return async (input: RequestInfo | URL) =>
    new URL((input as Request).url).pathname.startsWith('/api/events') ? jsonResponse([]) : page();
}

async function renderScreen(props: { eventId?: string } = {}) {
  await render(
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <QueryClientProvider client={client}>
        <OutingsScreen {...props} />
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
}

beforeEach(async () => {
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  mockRouter.canGoBack.mockReturnValue(true);
  mockMeId = 'me';
  fetchSpy = jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation(answerWith(() => jsonResponse(outingPage([myOuting, otherOuting]))));
});

afterEach(async () => {
  await pending.release();
  client.clear();
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

describe('OutingsScreen of the person', () => {
  it('has the title of the screen as a header', async () => {
    await renderScreen();

    expect(screen.getByRole('header', { name: 'Les meves sortides' })).toBeOnTheScreen();
  });

  it('passes who I am to the list: my own name is not a link, the others are (TG-669)', async () => {
    mockMeId = myOuting.author.id;
    await renderScreen();

    await screen.findByText(myOuting.title);

    expect(screen.queryByRole('button', { name: myOuting.author.display_name })).toBeNull();
    expect(screen.getByRole('button', { name: 'Una usuària de Perseida' })).toBeOnTheScreen();
  });

  it('asks for the outings of the session, with its token, and lists them', async () => {
    await renderScreen();

    expect(await screen.findByText(myOuting.title)).toBeOnTheScreen();
    expect(screen.getByText(otherOuting.title)).toBeOnTheScreen();
    const [request] = requestsTo('/api/outings');
    expect(new URL(request.url).searchParams.get('mine')).toBe('true');
    expect(new URL(request.url).searchParams.has('event_id')).toBe(false);
    expect(request.headers.get('Authorization')).toBe('Bearer access-1');
  });

  it('says it is loading, in a way a screen reader announces', async () => {
    fetchSpy.mockImplementation(() => pending.neverAnswered());

    await renderScreen();

    expect(screen.getByLabelText('Carregant sortides')).toBeOnTheScreen();
  });

  it('says there are no outings yet', async () => {
    fetchSpy.mockImplementation(async () => jsonResponse(outingPage([])));

    await renderScreen();

    expect(await screen.findByText('Crea la teva primera sortida')).toBeOnTheScreen();
  });

  it('opens the outing the person taps', async () => {
    await renderScreen();

    await fireEvent.press(await screen.findByText(myOuting.title));

    expect(mockRouter.push).toHaveBeenCalledWith(`/outings/${myOuting.id}`);
  });

  it('creates a new outing from the button', async () => {
    await renderScreen();

    await fireEvent.press(await screen.findByRole('button', { name: 'Crea una sortida' }));

    expect(mockRouter.push).toHaveBeenCalledWith({
      pathname: '/outings/new',
      params: { openedAt: expect.any(String) },
    });
  });
});

describe('OutingsScreen opening the form (TG-868)', () => {
  it('marks each opening, so the form starts again', async () => {
    await renderScreen();
    const button = await screen.findByRole('button', { name: 'Crea una sortida' });
    const now = jest.spyOn(Date, 'now').mockReturnValue(1);

    await fireEvent.press(button);
    now.mockReturnValue(2);
    await fireEvent.press(button);

    expect(mockRouter.push.mock.calls.map(([href]) => href.params.openedAt)).toEqual(['1', '2']);
  });
});

describe('OutingsScreen pagination (TG-644)', () => {
  const thirdOuting = {
    ...otherOuting,
    id: '01a19288-a3f6-7576-a37b-8929dd7f4010',
    title: 'Tercera',
  };

  /** The first page has a cursor; the one asked with it is `next`. */
  function answerPages(next: () => Promise<Response> | Response) {
    fetchSpy.mockImplementation(async (input) =>
      answerWith(() =>
        new URL((input as Request).url).searchParams.get('cursor') === 'c1'
          ? next()
          : jsonResponse(outingPage([myOuting, otherOuting], 'c1')),
      )(input),
    );
  }

  function list() {
    return screen.getByLabelText('Llista de sortides');
  }

  it('asks for the next page with its cursor when the list reaches the end', async () => {
    answerPages(() => jsonResponse(outingPage([thirdOuting])));
    await renderScreen();
    await screen.findByText(myOuting.title);

    await fireEvent(list(), 'endReached');

    expect(await screen.findByText(thirdOuting.title)).toBeOnTheScreen();
    const requests = requestsTo('/api/outings');
    expect(requests).toHaveLength(2);
    expect(new URL(requests[1].url).searchParams.get('cursor')).toBe('c1');
    expect(new URL(requests[1].url).searchParams.get('mine')).toBe('true');
  });

  it('keeps the rows of the first page when the next arrives', async () => {
    answerPages(() => jsonResponse(outingPage([thirdOuting])));
    await renderScreen();
    await screen.findByText(myOuting.title);

    await fireEvent(list(), 'endReached');

    await screen.findByText(thirdOuting.title);
    expect(screen.getByText(myOuting.title)).toBeOnTheScreen();
    expect(screen.getByText(otherOuting.title)).toBeOnTheScreen();
  });

  it('asks for nothing more at the end of the list when there is no next page', async () => {
    await renderScreen();
    await screen.findByText(myOuting.title);

    await fireEvent(list(), 'endReached');

    expect(requestsTo('/api/outings')).toHaveLength(1);
  });

  it('shows a loading indicator while the next page comes and hides it after', async () => {
    answerPages(() => pending.neverAnswered());
    await renderScreen();
    await screen.findByText(myOuting.title);
    expect(screen.queryByLabelText('Carregant sortides')).toBeNull();

    await fireEvent(list(), 'endReached');

    expect(await screen.findByLabelText('Carregant sortides')).toBeOnTheScreen();
    expect(screen.getByText(myOuting.title)).toBeOnTheScreen();
  });

  it('does not ask for the same page twice while it is on its way', async () => {
    answerPages(() => pending.neverAnswered());
    await renderScreen();
    await screen.findByText(myOuting.title);

    await fireEvent(list(), 'endReached');
    await screen.findByLabelText('Carregant sortides');
    await fireEvent(list(), 'endReached');

    expect(requestsTo('/api/outings')).toHaveLength(2);
  });
});

describe('OutingsScreen when the next page fails (TG-644)', () => {
  const thirdOuting = {
    ...otherOuting,
    id: '01a19288-a3f6-7576-a37b-8929dd7f4010',
    title: 'Tercera',
  };
  const RETRY = { name: 'Torna-ho a provar' };

  /** The first page has the cursor `c1`; the page asked with it answers with the given one. */
  function answerNext(next: () => Promise<Response> | Response) {
    fetchSpy.mockImplementation(async (input) =>
      answerWith(() =>
        new URL((input as Request).url).searchParams.get('cursor') === 'c1'
          ? next()
          : jsonResponse(outingPage([myOuting, otherOuting], 'c1')),
      )(input),
    );
  }

  async function failNextPage() {
    answerNext(() => problemResponse(503, 'SESSION_UNAVAILABLE'));
    await renderScreen();
    await screen.findByText(myOuting.title);
    await fireEvent(screen.getByLabelText('Llista de sortides'), 'endReached');
    return screen.findByRole('alert', {}, { timeout: 5000 });
  }

  it('keeps the list and the new outing button, with the error at the foot of the list', async () => {
    const alert = await failNextPage();

    expect(within(screen.getByLabelText('Llista de sortides')).getByRole('alert')).toBe(alert);
    expect(screen.getByText(myOuting.title)).toBeOnTheScreen();
    expect(screen.getByText(otherOuting.title)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Crea una sortida' })).toBeOnTheScreen();
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });

  it('keeps the new outing button working', async () => {
    await failNextPage();

    await fireEvent.press(screen.getByRole('button', { name: 'Crea una sortida' }));

    expect(mockRouter.push).toHaveBeenCalledWith({
      pathname: '/outings/new',
      params: { openedAt: expect.any(String) },
    });
  });

  it('offers no retry when the error is final, and keeps the list and the new outing button', async () => {
    answerNext(() => problemResponse(401, 'INVALID_SESSION'));
    await renderScreen();
    await screen.findByText(myOuting.title);
    await fireEvent(screen.getByLabelText('Llista de sortides'), 'endReached');

    await screen.findByRole('alert', {}, { timeout: 5000 });

    expect(screen.queryByRole('button', RETRY)).toBeNull();
    expect(screen.getByText(myOuting.title)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Crea una sortida' })).toBeOnTheScreen();
  });

  it('asks again only for the page that failed, with the same cursor', async () => {
    await failNextPage();
    const before = requestsTo('/api/outings').length;
    answerNext(() => jsonResponse(outingPage([thirdOuting])));

    await fireEvent.press(screen.getByRole('button', RETRY));

    await screen.findByText(thirdOuting.title);
    const retried = requestsTo('/api/outings').slice(before);
    expect(retried).toHaveLength(1);
    expect(new URL(retried[0].url).searchParams.get('cursor')).toBe('c1');
  });

  it('shows the new rows and drops the error row when the retry works', async () => {
    await failNextPage();
    answerNext(() => jsonResponse(outingPage([thirdOuting])));

    await fireEvent.press(screen.getByRole('button', RETRY));

    expect(await screen.findByText(thirdOuting.title)).toBeOnTheScreen();
    expect(screen.getByText(myOuting.title)).toBeOnTheScreen();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('button', RETRY)).toBeNull();
  });

  it('keeps the full-screen error panel when the first page is the one that fails', async () => {
    fetchSpy.mockImplementation(async () => problemResponse(503, 'SESSION_UNAVAILABLE'));

    await renderScreen();

    expect(await screen.findByRole('alert')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Llista de sortides')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Crea una sortida' })).toBeNull();
  });
});

describe('OutingsScreen of an event', () => {
  it('has the title of the screen and asks for the outings of the event', async () => {
    await renderScreen({ eventId: 'event-1' });

    expect(screen.getByRole('header', { name: "Sortides de l'esdeveniment" })).toBeOnTheScreen();
    await screen.findByText(myOuting.title);
    const [request] = requestsTo('/api/outings');
    expect(new URL(request.url).searchParams.get('event_id')).toBe('event-1');
    expect(new URL(request.url).searchParams.has('mine')).toBe(false);
  });

  it('says there are no outings for the event yet', async () => {
    fetchSpy.mockImplementation(async () => jsonResponse(outingPage([])));

    await renderScreen({ eventId: 'event-1' });

    expect(
      await screen.findByText("Crea la primera sortida d'aquest esdeveniment"),
    ).toBeOnTheScreen();
  });

  it('creates a new outing linked to the event', async () => {
    await renderScreen({ eventId: 'event-1' });

    await fireEvent.press(await screen.findByRole('button', { name: 'Crea una sortida' }));

    expect(mockRouter.push).toHaveBeenCalledWith({
      pathname: '/outings/new',
      params: { eventId: 'event-1', openedAt: expect.any(String) },
    });
  });
});

type Node = ReturnType<typeof screen.getByText>;

/**
 * The host View that draws a text: the panel the message sits in. RNTL has no layout to measure,
 * so "in the same panel as the message" is the closest the tree can tell (TG-868, criterion 1).
 */
function panelOf(text: Node): Node {
  let node: Node | null = text;
  while (node && !(typeof node.type === 'string' && node.type === 'View')) node = node.parent;
  if (!node) throw new Error('the message is not drawn inside a View');
  return node;
}

describe('OutingsScreen with no outings yet (TG-868)', () => {
  beforeEach(() => {
    fetchSpy.mockImplementation(async () => jsonResponse(outingPage([])));
  });

  it('puts the new outing button in the panel of the message, not at the foot (person)', async () => {
    await renderScreen();
    const message = await screen.findByText('Crea la teva primera sortida');

    expect(
      within(panelOf(message)).getByRole('button', { name: 'Crea una sortida' }),
    ).toBeOnTheScreen();
  });

  it('puts the new outing button in the panel of the message, not at the foot (event)', async () => {
    await renderScreen({ eventId: 'event-1' });
    const message = await screen.findByText("Crea la primera sortida d'aquest esdeveniment");

    expect(
      within(panelOf(message)).getByRole('button', { name: 'Crea una sortida' }),
    ).toBeOnTheScreen();
  });

  it('shows only one new outing button when there are no outings (person)', async () => {
    await renderScreen();
    await screen.findByText('Crea la teva primera sortida');

    expect(screen.getAllByRole('button', { name: 'Crea una sortida' })).toHaveLength(1);
  });

  it('shows only one new outing button when there are no outings (event)', async () => {
    await renderScreen({ eventId: 'event-1' });
    await screen.findByText("Crea la primera sortida d'aquest esdeveniment");

    expect(screen.getAllByRole('button', { name: 'Crea una sortida' })).toHaveLength(1);
  });

  // Only the icon name is asserted: the weight suffix (`-undefined` for the default weight) is a phosphor detail.
  it('draws a plus icon inside the new outing button (person) (TG-868, criterion 3)', async () => {
    await renderScreen();
    await screen.findByText('Crea la teva primera sortida');

    expect(
      within(screen.getByRole('button', { name: 'Crea una sortida' })).getByTestId(
        /^phosphor-react-native-plus-/,
      ),
    ).toBeOnTheScreen();
  });

  it('draws a plus icon inside the new outing button (event) (TG-868, criterion 3)', async () => {
    await renderScreen({ eventId: 'event-1' });
    await screen.findByText("Crea la primera sortida d'aquest esdeveniment");

    expect(
      within(screen.getByRole('button', { name: 'Crea una sortida' })).getByTestId(
        /^phosphor-react-native-plus-/,
      ),
    ).toBeOnTheScreen();
  });

  it('draws the new outing button as a big circle (TG-868, criterion 3)', async () => {
    await renderScreen();
    await screen.findByText('Crea la teva primera sortida');

    expect(screen.getByRole('button', { name: 'Crea una sortida' })).toHaveStyle({
      width: 96,
      minHeight: 96,
    });
  });
});

describe('OutingsScreen with outings already (TG-868)', () => {
  it.each([
    ['person', undefined],
    ['event', 'event-1'],
  ])('heads the list with the only new outing button, with a plus (%s)', async (_, eventId) => {
    await renderScreen({ eventId });
    const list = await screen.findByLabelText('Llista de sortides');

    const button = within(list).getByRole('button', { name: 'Crea una sortida' });
    expect(within(button).getByTestId(/^phosphor-react-native-plus-/)).toBeOnTheScreen();
    expect(screen.getAllByRole('button', { name: 'Crea una sortida' })).toHaveLength(1);
  });
});

describe('OutingsScreen create cards (TG-868)', () => {
  const tintOfPanelAround = (text: string) => {
    let node: Node | null = screen.getByText(text);
    while (node && node.props.testID !== 'glass-panel') node = node.parent;
    return StyleSheet.flatten(node?.props.style).backgroundColor;
  };

  it('draws the empty state on the tinted glass', async () => {
    fetchSpy.mockImplementation(async () => jsonResponse(outingPage([])));
    await renderScreen();
    await screen.findByText('Crea la teva primera sortida');

    expect(tintOfPanelAround('Crea la teva primera sortida')).toBe(colors.dia.surface.glassAction);
  });

  it('draws the bar over the list on the tinted glass', async () => {
    await renderScreen();
    await screen.findByLabelText('Llista de sortides');

    expect(tintOfPanelAround('Crea una sortida')).toBe(colors.dia.surface.glassAction);
  });
});

describe('OutingsScreen foot (TG-868)', () => {
  it('keeps what is under the list clear of the bottom of the phone', async () => {
    await render(
      <SafeAreaProvider
        initialMetrics={{ ...SAFE_AREA, insets: { ...SAFE_AREA.insets, bottom: 34 } }}
      >
        <QueryClientProvider client={client}>
          <OutingsScreen />
        </QueryClientProvider>
      </SafeAreaProvider>,
    );

    expect(await screen.findByTestId('outings-foot')).toHaveStyle({ paddingBottom: 34 });
  });
});

describe('OutingsScreen errors and navigation', () => {
  it('shows the text of the error code and invites to try again when it is transient', async () => {
    fetchSpy.mockImplementation(async () => problemResponse(503, 'SESSION_UNAVAILABLE'));

    await renderScreen();

    expect(await screen.findByRole('alert')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Torna-ho a provar' })).toBeOnTheScreen();
  });

  it('asks again when the person tries again', async () => {
    fetchSpy.mockImplementationOnce(async () => problemResponse(503, 'SESSION_UNAVAILABLE'));
    fetchSpy.mockImplementationOnce(async () => problemResponse(503, 'SESSION_UNAVAILABLE'));
    await renderScreen();
    await screen.findByRole('alert');
    fetchSpy.mockImplementation(answerWith(() => jsonResponse(outingPage([myOuting]))));

    await fireEvent.press(screen.getByRole('button', { name: 'Torna-ho a provar' }));

    expect(await screen.findByText(myOuting.title)).toBeOnTheScreen();
  });

  it('offers no retry when the error is final', async () => {
    fetchSpy.mockImplementation(async () => problemResponse(401, 'INVALID_SESSION'));

    await renderScreen();

    expect(await screen.findByRole('alert')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Torna-ho a provar' })).toBeNull();
  });

  it('goes back with the back button', async () => {
    await renderScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Torna' }));

    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('goes home when it was opened from a link and there is nowhere to go back to', async () => {
    mockRouter.canGoBack.mockReturnValue(false);
    await renderScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Torna' }));

    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/'));
    expect(mockRouter.back).not.toHaveBeenCalled();
  });
});

describe('Outings list: updated on (TG-66 #793, PR 5b)', () => {
  afterEach(async () => {
    await setConnection(true);
  });

  it('says offline when the data on screen was read', async () => {
    const clock = freezeUpdatedAt();
    await renderScreen();
    await screen.findByText(myOuting.title);
    clock.mockRestore();

    await setConnection(false);

    expect(screen.getByText(updatedAtText())).toBeOnTheScreen();
  });
});
