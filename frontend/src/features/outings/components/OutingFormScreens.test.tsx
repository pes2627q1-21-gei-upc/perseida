import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { myOuting } from '../../../../__mocks__/outings';
import { pendingResponses } from '../../../../__mocks__/pendingResponses';
import { mockUserProfile } from '../../../../__mocks__/profile';
import { AppError } from '../../../shared/errors';
import { currentUserKeys } from '../../auth/hooks/useCurrentUser';
import { saveTokens } from '../../auth/tokenStorage';
import { type OutingFormValues, outingToValues } from '../outingForm';
import { EditOutingScreen } from './EditOutingScreen';
import { NewOutingScreen } from './NewOutingScreen';

const mockRouter = {
  back: jest.fn(),
  canGoBack: jest.fn(() => true),
  push: jest.fn(),
  replace: jest.fn(),
};
const mockFocusCallbacks: (() => void)[] = [];
const mockNavigationListeners = new Map<string, (event: { preventDefault: () => void }) => void>();
const mockNavigation = {
  addListener: jest.fn(
    (type: string, listener: (event: { preventDefault: () => void }) => void) => {
      mockNavigationListeners.set(type, listener);
      return () => mockNavigationListeners.delete(type);
    },
  ),
};
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useNavigation: () => mockNavigation,
  useFocusEffect: (callback: () => void) => {
    mockFocusCallbacks.push(callback);
  },
}));
let mockFormMounts = 0;

// SecureStore is native: an in-memory store stands in for the device keychain.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

// The form has its own tests: here it is a button that hands the screen the values it is asked
// to, and shows what the screen gave it.
let mockFormProps: {
  initial: OutingFormValues;
  editing?: boolean;
  onSubmit: (values: OutingFormValues) => Promise<unknown>;
  onDirtyChange: (dirty: boolean) => void;
};
let mockSubmitted: OutingFormValues | undefined;
let mockSubmitResult: unknown;
jest.mock('./OutingForm', () => {
  const { Pressable, Text } = jest.requireActual('react-native');
  const { useEffect } = jest.requireActual('react');
  return {
    OutingForm: (props: typeof mockFormProps) => {
      mockFormProps = props;
      useEffect(() => {
        mockFormMounts += 1;
      }, []);
      return (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="send form"
          onPress={() => {
            if (mockSubmitted) {
              props.onSubmit(mockSubmitted).then(
                (value) => (mockSubmitResult = value),
                (error) => (mockSubmitResult = error),
              );
            }
          }}
        >
          <Text>form</Text>
        </Pressable>
      );
    },
  };
});

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

let client: QueryClient;
let fetchSpy: jest.SpyInstance;
const pending = pendingResponses();
let answer: (request: Request) => Response | Promise<Response>;

function requests(method: string) {
  return fetchSpy.mock.calls
    .map(([input]) => input as Request)
    .filter((request) => request.method === method);
}

function wrap(element: React.ReactElement) {
  return render(
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <QueryClientProvider client={client}>{element}</QueryClientProvider>
    </SafeAreaProvider>,
  );
}

const values: OutingFormValues = {
  title: ' Perseides ',
  description: '',
  startsAt: new Date('2099-08-12T20:00:00Z'),
  endsAt: new Date('2099-08-13T02:00:00Z'),
  location: { latitude: 42.05, longitude: 0.73 },
  place: null,
  eventId: 'event-1',
};

beforeEach(async () => {
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  mockRouter.canGoBack.mockReturnValue(true);
  mockSubmitted = undefined;
  mockFormMounts = 0;
  mockSubmitResult = undefined;
  mockFocusCallbacks.length = 0;
  mockNavigationListeners.clear();
  mockNavigation.addListener.mockClear();
  answer = () => jsonResponse(myOuting);
  fetchSpy = jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (input) => answer(input as Request));
});

afterEach(async () => {
  await pending.release();
  client.clear();
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

describe('NewOutingScreen', () => {
  it('has the title of a new outing as a header', async () => {
    await wrap(<NewOutingScreen />);

    expect(screen.getByRole('header', { name: 'Nova sortida' })).toBeOnTheScreen();
  });

  it('starts with an empty outing', async () => {
    await wrap(<NewOutingScreen />);

    expect(mockFormProps.editing).toBeFalsy();
    expect(mockFormProps.initial).toMatchObject({ title: '', location: null, eventId: null });
  });

  it('starts linked to the event it was opened from', async () => {
    await wrap(<NewOutingScreen eventId="event-1" />);

    expect(mockFormProps.initial.eventId).toBe('event-1');
  });

  it('creates the outing with the body of the API and opens it', async () => {
    mockSubmitted = values;
    await wrap(<NewOutingScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'send form' }));

    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith(`/outings/${myOuting.id}`));
    const [request] = requests('POST');
    expect(new URL(request.url).pathname).toBe('/api/outings');
    expect(request.headers.get('Authorization')).toBe('Bearer access-1');
    expect(await request.json()).toEqual({
      title: 'Perseides',
      description: '',
      starts_at: '2099-08-12T20:00:00.000Z',
      ends_at: '2099-08-13T02:00:00.000Z',
      location: { latitude: 42.05, longitude: 0.73 },
      place: null,
      event_id: 'event-1',
      // TG-66: a retry after a network failure does not create it twice.
      client_id: expect.stringMatching(/^[0-9a-f-]{36}$/i),
    });
  });

  describe('without connection (TG-66)', () => {
    beforeEach(() => {
      client.setQueryData(currentUserKeys.me(), mockUserProfile);
      onlineManager.setOnline(false);
    });

    afterEach(() => {
      onlineManager.setOnline(true);
    });

    it('keeps the outing to send later and goes back, not to /outings/undefined', async () => {
      mockSubmitted = values;
      await wrap(<NewOutingScreen />);

      await fireEvent.press(screen.getByRole('button', { name: 'send form' }));

      await waitFor(() => expect(mockRouter.back).toHaveBeenCalledTimes(1));
      expect(mockRouter.replace).not.toHaveBeenCalled();
      expect(requests('POST')).toHaveLength(0);
    });

    it('goes to the outings when there is nowhere to go back to', async () => {
      mockRouter.canGoBack.mockReturnValue(false);
      mockSubmitted = values;
      await wrap(<NewOutingScreen />);

      await fireEvent.press(screen.getByRole('button', { name: 'send form' }));

      await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/outings'));
      expect(mockRouter.back).not.toHaveBeenCalled();
    });
  });

  it('gives the form the error of the server and does not leave the screen', async () => {
    mockSubmitted = values;
    answer = () => problemResponse(422, 'OUTING_STARTS_IN_PAST');
    await wrap(<NewOutingScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'send form' }));

    await waitFor(() => expect(mockSubmitResult).toBeInstanceOf(AppError));
    expect(mockSubmitResult).toMatchObject({ code: 'OUTING_STARTS_IN_PAST' });
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('goes back with the back button', async () => {
    await wrap(<NewOutingScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Torna' }));

    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['new', <NewOutingScreen key="new" />],
    ['edited', <EditOutingScreen key="edited" id={myOuting.id} />],
  ])(
    'asks before leaving a changed %s outing and lets the person keep editing',
    async (_, element) => {
      await wrap(element);
      await screen.findByRole('button', { name: 'send form' });
      await act(async () => mockFormProps.onDirtyChange(true));

      await fireEvent.press(screen.getByRole('button', { name: 'Torna' }));

      expect(screen.getByRole('header', { name: 'Descartar canvis?' })).toBeOnTheScreen();
      expect(mockRouter.back).not.toHaveBeenCalled();
      await fireEvent.press(screen.getByRole('button', { name: 'Continua editant' }));
      expect(screen.queryByRole('header', { name: 'Descartar canvis?' })).toBeNull();
      expect(mockRouter.back).not.toHaveBeenCalled();
    },
  );

  it('discards the changed new outing only after confirmation', async () => {
    await wrap(<NewOutingScreen />);
    await screen.findByRole('button', { name: 'send form' });
    await act(async () => mockFormProps.onDirtyChange(true));
    await fireEvent.press(screen.getByRole('button', { name: 'Torna' }));

    await fireEvent.press(screen.getByRole('button', { name: 'Surt sense desar' }));

    await waitFor(() => expect(mockRouter.back).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mockFormMounts).toBe(2));
  });

  it('prevents a native navigation gesture and asks before discarding an edited outing', async () => {
    await wrap(<EditOutingScreen id={myOuting.id} />);
    await screen.findByRole('button', { name: 'send form' });
    await act(async () => mockFormProps.onDirtyChange(true));
    const preventDefault = jest.fn();

    await act(async () => mockNavigationListeners.get('beforeRemove')?.({ preventDefault }));

    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('header', { name: 'Descartar canvis?' })).toBeOnTheScreen();
    expect(mockRouter.back).not.toHaveBeenCalled();
  });
});

describe('EditOutingScreen', () => {
  it('says it is loading', async () => {
    fetchSpy.mockImplementation(() => pending.neverAnswered());

    await wrap(<EditOutingScreen id={myOuting.id} />);

    expect(screen.getByLabelText('Carregant sortides')).toBeOnTheScreen();
  });

  it('shows the text of the error when the outing cannot be read', async () => {
    answer = () => problemResponse(404, 'OUTING_NOT_FOUND');

    await wrap(<EditOutingScreen id={myOuting.id} />);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Aquesta sortida no existeix o s'ha esborrat.",
    );
  });

  it('opens the form with the values of the outing, as an edition', async () => {
    await wrap(<EditOutingScreen id={myOuting.id} />);

    expect(await screen.findByRole('header', { name: 'Edita la sortida' })).toBeOnTheScreen();
    // The title is there while the outing loads: wait for the form before reading its props.
    await screen.findByRole('button', { name: 'send form' });
    expect(mockFormProps.editing).toBe(true);
    expect(mockFormProps.initial).toEqual(outingToValues(myOuting));
  });

  it('sends only what changed and goes back', async () => {
    await wrap(<EditOutingScreen id={myOuting.id} />);
    await screen.findByRole('button', { name: 'send form' });
    mockSubmitted = { ...outingToValues(myOuting), title: 'Nou títol' };

    await fireEvent.press(screen.getByRole('button', { name: 'send form' }));

    await waitFor(() => expect(mockRouter.back).toHaveBeenCalledTimes(1));
    const [request] = requests('PATCH');
    expect(new URL(request.url).pathname).toBe(`/api/outings/${myOuting.id}`);
    expect(request.headers.get('Authorization')).toBe('Bearer access-1');
    expect(await request.json()).toEqual({
      title: 'Nou títol',
      client_updated_at: expect.any(String),
    });
  });

  it('calls nothing and goes back when nothing changed', async () => {
    await wrap(<EditOutingScreen id={myOuting.id} />);
    await screen.findByRole('button', { name: 'send form' });
    mockSubmitted = outingToValues(myOuting);

    await fireEvent.press(screen.getByRole('button', { name: 'send form' }));

    await waitFor(() => expect(mockRouter.back).toHaveBeenCalledTimes(1));
    expect(requests('PATCH')).toHaveLength(0);
  });

  it('gives the form the error of the server and stays', async () => {
    await wrap(<EditOutingScreen id={myOuting.id} />);
    await screen.findByRole('button', { name: 'send form' });
    mockSubmitted = { ...outingToValues(myOuting), title: 'Nou títol' };
    answer = (request) =>
      request.method === 'PATCH'
        ? problemResponse(403, 'OUTING_FORBIDDEN')
        : jsonResponse(myOuting);

    await fireEvent.press(screen.getByRole('button', { name: 'send form' }));

    await waitFor(() => expect(mockSubmitResult).toMatchObject({ code: 'OUTING_FORBIDDEN' }));
    expect(mockRouter.back).not.toHaveBeenCalled();
  });
});

// The tab layout keeps these screens mounted: the form is kept until it is opened again (TG-868).
describe('the outing forms of a screen kept mounted', () => {
  async function mountedScreen(element: React.ReactElement) {
    const view = await wrap(element);
    await screen.findByRole('button', { name: 'send form' });
    return (next: React.ReactElement) =>
      view.rerender(
        <SafeAreaProvider initialMetrics={SAFE_AREA}>
          <QueryClientProvider client={client}>{next}</QueryClientProvider>
        </SafeAreaProvider>,
      );
  }

  it.each([
    ['new', <NewOutingScreen key="new" openedAt="1" />],
    ['edit', <EditOutingScreen key="edit" id={myOuting.id} openedAt="1" />],
  ])('keeps the %s form when coming back to it from another screen', async (_, element) => {
    await mountedScreen(element);

    await act(async () => mockFocusCallbacks.forEach((focus) => focus()));

    expect(mockFormMounts).toBe(1);
  });

  it('starts a new outing from an empty form when it is opened again', async () => {
    const rerender = await mountedScreen(<NewOutingScreen openedAt="1" />);
    const first = mockFormProps.initial;

    await rerender(<NewOutingScreen openedAt="2" />);

    expect(mockFormMounts).toBe(2);
    expect(mockFormProps.initial).not.toBe(first);
    expect(mockFormProps.initial.title).toBe('');
  });

  it('edits an outing from its saved values when it is opened again', async () => {
    const rerender = await mountedScreen(<EditOutingScreen id={myOuting.id} openedAt="1" />);

    await rerender(<EditOutingScreen id={myOuting.id} openedAt="2" />);

    expect(mockFormMounts).toBe(2);
    expect(mockFormProps.initial).toEqual(outingToValues(myOuting));
  });
});
