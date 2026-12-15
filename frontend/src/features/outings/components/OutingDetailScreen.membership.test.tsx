import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { myOuting } from '../../../../__mocks__/outings';
import { deferredResponse, pendingResponses } from '../../../../__mocks__/pendingResponses';
import { AppError } from '../../../shared/errors';
import i18n from '../../../shared/i18n';
import { saveTokens } from '../../auth/tokenStorage';
import { OutingDetailScreen } from './OutingDetailScreen';

const mockExport = jest.fn();
jest.mock('../api/calendar', () => ({ exportOutingCalendar: (id: string) => mockExport(id) }));

const mockRouter = {
  back: jest.fn(),
  canGoBack: jest.fn(() => true),
  push: jest.fn(),
  replace: jest.fn(),
};
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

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

const AUTHOR = {
  id: myOuting.author.id,
  email: 'raquel@example.com',
  display_name: 'Raquel',
  avatar_url: null,
  preferred_language: 'ca',
  role: 'user',
};
const GUEST = { ...AUTHOR, id: '01a19288-a3f6-7576-a37b-8929dd7f0999', display_name: 'Pau' };

const PARTICIPATION = `/api/outings/${myOuting.id}/participation`;

let client: QueryClient;
let fetchSpy: jest.SpyInstance;
const pending = pendingResponses();
let me: () => Response | Promise<Response>;
let outing: { is_participant: boolean };
let join: () => Response | Promise<Response>;
let leave: () => Response | Promise<Response>;

function requests(method: string, path: string) {
  return fetchSpy.mock.calls
    .map(([input]) => input as Request)
    .filter((request) => request.method === method && new URL(request.url).pathname === path);
}

async function renderScreen() {
  await render(
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <QueryClientProvider client={client}>
        <OutingDetailScreen id={myOuting.id} />
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
}

beforeEach(async () => {
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  mockRouter.canGoBack.mockReturnValue(true);
  me = () => jsonResponse(GUEST);
  outing = { is_participant: false };
  join = () => {
    outing = { is_participant: true };
    return new Response(null, { status: 201 });
  };
  leave = () => {
    outing = { is_participant: false };
    return new Response(null, { status: 204 });
  };
  fetchSpy = jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const request = input as Request;
    const { pathname } = new URL(request.url);
    if (pathname === '/api/users/me') return me();
    if (pathname === PARTICIPATION) return request.method === 'PUT' ? join() : leave();
    if (pathname === `/api/outings/${myOuting.id}`) {
      return jsonResponse({ ...myOuting, ...outing });
    }
    throw new Error(`unexpected request to ${request.method} ${pathname}`);
  });
});

afterEach(async () => {
  await pending.release();
  client.clear();
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

describe('OutingDetailScreen, joining the outing (TG-668)', () => {
  it('joins with the token of the session and then offers the chat and leaving', async () => {
    await renderScreen();

    await fireEvent.press(await screen.findByRole('button', { name: "Apunta-m'hi" }));

    expect(await screen.findByRole('button', { name: 'Xat de la sortida' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Surt de la sortida' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: "Apunta-m'hi" })).toBeNull();
    expect(requests('PUT', PARTICIPATION)[0]?.headers.get('Authorization')).toBe('Bearer access-1');
  });

  it('says it, as a polite live region and out loud on iOS', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    await renderScreen();

    await fireEvent.press(await screen.findByRole('button', { name: "Apunta-m'hi" }));

    const notice = await screen.findByText("T'has apuntat a la sortida.");
    expect(notice.props.accessibilityLiveRegion).toBe('polite');
    expect(announce).toHaveBeenCalledWith("T'has apuntat a la sortida.");
  });

  it('has the join button busy while the request is on its way, and sends it once', async () => {
    const answer = deferredResponse();
    join = () => answer.response;
    await renderScreen();

    const button = await screen.findByRole('button', { name: "Apunta-m'hi" });
    await fireEvent.press(button);
    await fireEvent.press(button);

    await waitFor(() => expect(screen.getByRole('button', { name: "Apunta-m'hi" })).toBeBusy());
    expect(requests('PUT', PARTICIPATION)).toHaveLength(1);
    answer.answer(new Response(null, { status: 201 }));
  });

  it('says why when it cannot be done, and keeps the join button', async () => {
    join = () => problemResponse(404, 'OUTING_NOT_FOUND');
    await renderScreen();

    await fireEvent.press(await screen.findByRole('button', { name: "Apunta-m'hi" }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Aquesta sortida no existeix o s'ha esborrat.",
    );
    expect(screen.getByRole('button', { name: "Apunta-m'hi" })).toBeOnTheScreen();
    expect(screen.queryByText("T'has apuntat a la sortida.")).toBeNull();
  });

  it('says it with the generic text when the failure is not an AppError', async () => {
    join = () => {
      throw new TypeError('boom');
    };
    await renderScreen();

    await fireEvent.press(await screen.findByRole('button', { name: "Apunta-m'hi" }));

    expect(await screen.findByRole('alert')).toBeOnTheScreen();
  });
});

describe('OutingDetailScreen, leaving the outing (TG-668)', () => {
  beforeEach(() => {
    outing = { is_participant: true };
  });

  it('leaves and then offers to join again, with no chat', async () => {
    await renderScreen();

    await fireEvent.press(await screen.findByRole('button', { name: 'Surt de la sortida' }));

    expect(await screen.findByRole('button', { name: "Apunta-m'hi" })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Xat de la sortida' })).toBeNull();
    expect(requests('DELETE', PARTICIPATION)[0]?.headers.get('Authorization')).toBe(
      'Bearer access-1',
    );
  });

  it('says it, as a polite live region and out loud on iOS', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    await renderScreen();

    await fireEvent.press(await screen.findByRole('button', { name: 'Surt de la sortida' }));

    const notice = await screen.findByText('Has deixat la sortida.');
    expect(notice.props.accessibilityLiveRegion).toBe('polite');
    expect(announce).toHaveBeenCalledWith('Has deixat la sortida.');
  });

  it('forgets the notice of joining when the person leaves, and the other way round', async () => {
    outing = { is_participant: false };
    await renderScreen();
    await fireEvent.press(await screen.findByRole('button', { name: "Apunta-m'hi" }));
    await screen.findByText("T'has apuntat a la sortida.");

    await fireEvent.press(await screen.findByRole('button', { name: 'Surt de la sortida' }));

    expect(await screen.findByText('Has deixat la sortida.')).toBeOnTheScreen();
    expect(screen.queryByText("T'has apuntat a la sortida.")).toBeNull();
  });

  it('has the leave button busy while the request is on its way', async () => {
    const answer = deferredResponse();
    leave = () => answer.response;
    await renderScreen();

    await fireEvent.press(await screen.findByRole('button', { name: 'Surt de la sortida' }));

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Surt de la sortida' })).toBeBusy(),
    );
    answer.answer(new Response(null, { status: 204 }));
  });

  it('says why the organiser cannot leave, if the server refuses it', async () => {
    leave = () => problemResponse(409, 'OUTING_AUTHOR_CANNOT_LEAVE');
    await renderScreen();

    await fireEvent.press(await screen.findByRole('button', { name: 'Surt de la sortida' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Qui organitza la sortida no la pot deixar. Si no hi vas, esborra-la.',
    );
    expect(screen.getByRole('button', { name: 'Surt de la sortida' })).toBeOnTheScreen();
  });

  it('opens the chat of the outing', async () => {
    await renderScreen();

    await fireEvent.press(await screen.findByRole('button', { name: 'Xat de la sortida' }));

    expect(mockRouter.push).toHaveBeenCalledWith(`/chat/outing/${myOuting.id}`);
  });
});

describe('OutingDetailScreen, the author (TG-668)', () => {
  it('has the chat, but not the way to leave her own outing', async () => {
    me = () => jsonResponse(AUTHOR);
    outing = { is_participant: true };
    await renderScreen();

    expect(await screen.findByRole('button', { name: 'Xat de la sortida' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Surt de la sortida' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Edita' })).toBeOnTheScreen();
  });

  it('shows no button to take part until it is known who the person is', async () => {
    const answer = deferredResponse();
    me = () => answer.response;
    outing = { is_participant: true };
    await renderScreen();

    await screen.findByRole('header', { name: myOuting.title });

    expect(screen.queryByRole('button', { name: 'Surt de la sortida' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Xat de la sortida' })).toBeNull();
    answer.answer(jsonResponse(AUTHOR));
  });

  it('shows no button to take part if it cannot be known who the person is', async () => {
    me = () => problemResponse(401, 'INVALID_SESSION');
    outing = { is_participant: true };
    await renderScreen();

    await screen.findByRole('header', { name: myOuting.title });
    await waitFor(() => expect(requests('GET', '/api/users/me')).toHaveLength(1));

    expect(screen.queryByRole('button', { name: 'Surt de la sortida' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Xat de la sortida' })).toBeNull();
    expect(screen.queryByRole('button', { name: "Apunta-m'hi" })).toBeNull();
  });
});

describe('OutingDetailScreen, adding the outing to the calendar (TG-868)', () => {
  const press = async () =>
    fireEvent.press(await screen.findByRole('button', { name: 'Calendari: afegeix la sortida' }));

  beforeEach(() => {
    outing = { is_participant: true };
    mockExport.mockReset();
  });

  it('exports the outing on the screen', async () => {
    mockExport.mockResolvedValue(undefined);
    await renderScreen();

    await press();

    await waitFor(() => expect(mockExport).toHaveBeenCalledWith(myOuting.id));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says it when it fails, and forgets it on the next try', async () => {
    mockExport.mockRejectedValueOnce(
      new AppError({ kind: 'http', code: 'SHARE_FAILED', status: 0, retryable: true }),
    );
    mockExport.mockResolvedValue(undefined);
    await renderScreen();

    await press();
    expect(await screen.findByRole('alert')).toBeOnTheScreen();

    await press();
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('reads the failure out: a polite live region and out loud on iOS, every time', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    mockExport.mockRejectedValue(
      new AppError({ kind: 'http', code: 'SHARE_FAILED', status: 0, retryable: true }),
    );
    await renderScreen();
    const text = i18n.t('errors.SHARE_FAILED');

    await press();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(text);
    expect(alert.props.accessibilityLiveRegion).toBe('polite');
    const readOut = () => announce.mock.calls.filter(([message]) => message === text);
    expect(readOut()).toHaveLength(1);

    await press();
    await waitFor(() => expect(readOut()).toHaveLength(2));
  });
});
