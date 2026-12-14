import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { launchEvent, lunarEvent } from '../../../../__mocks__/events';
import { makePost } from '../../../../__mocks__/posts';
import { saveTokens } from '../../auth/tokenStorage';
import { NewPostModal } from './NewPostModal';

// SecureStore is native: an in-memory store stands in for the device keychain.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

const mockUseMapEvents = jest.fn();
jest.mock('../../events/hooks/useEvents', () => ({
  useMapEvents: () => mockUseMapEvents(),
}));

let client: QueryClient;

interface Call {
  method: string;
  pathname: string;
  body: unknown;
}

function mockFetch(respond: (call: Call) => Response) {
  const calls: Call[] = [];
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const text = await request.text();
    const call: Call = {
      method: request.method,
      pathname: new URL(request.url).pathname,
      body: text ? JSON.parse(text) : undefined,
    };
    calls.push(call);
    return respond(call);
  });
  return calls;
}

async function renderModal(visible: boolean, onClose = jest.fn(), onCreated = jest.fn()) {
  await render(
    <QueryClientProvider client={client}>
      <NewPostModal visible={visible} onClose={onClose} onCreated={onCreated} />
    </QueryClientProvider>,
  );
  return { onClose, onCreated };
}

beforeEach(async () => {
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  mockUseMapEvents.mockReset();
  mockUseMapEvents.mockReturnValue({
    data: {
      active: [{ ...launchEvent, status: 'active' }],
      upcoming: [{ ...lunarEvent, status: 'upcoming' }],
      all: [
        { ...launchEvent, status: 'active' },
        { ...lunarEvent, status: 'upcoming' },
      ],
    },
    isLoading: false,
    isError: false,
  });
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
});

afterEach(() => {
  client.clear();
  jest.restoreAllMocks();
});

describe('NewPostModal (TG-860)', () => {
  it('returns null without mounting when visible is false (TG-671)', async () => {
    await renderModal(false);

    expect(screen.toJSON()).toBeNull();
  });

  it('publishes a general post without an event and calls onCreated and onClose', async () => {
    const created = makePost(1, { text: 'Cel espectacular' });
    const calls = mockFetch(() => jsonResponse(created, 201));
    const { onClose, onCreated } = await renderModal(true);

    expect(screen.getByText('Nova publicació')).toBeOnTheScreen();
    expect(screen.getByText('Cap esdeveniment')).toBeOnTheScreen();

    await fireEvent.changeText(screen.getByLabelText('La teva publicació'), 'Cel espectacular');
    await fireEvent.press(screen.getByRole('button', { name: 'Publica' }));

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toMatchObject({
      method: 'POST',
      pathname: '/api/posts',
      body: { text: 'Cel espectacular' },
    });
    expect((calls[0]?.body as Record<string, unknown>).event_id).toBeUndefined();
    expect(onCreated).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('links an optional event when selected before publishing', async () => {
    const created = makePost(2, {
      text: 'Lluna brillant',
      event: { id: lunarEvent.id, title: lunarEvent.title },
    });
    const calls = mockFetch(() => jsonResponse(created, 201));
    const { onClose, onCreated } = await renderModal(true);

    await fireEvent.press(screen.getByRole('button', { name: lunarEvent.title }));
    await fireEvent.changeText(screen.getByLabelText('La teva publicació'), 'Lluna brillant');
    await fireEvent.press(screen.getByRole('button', { name: 'Publica' }));

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toMatchObject({
      method: 'POST',
      pathname: '/api/posts',
      body: { text: 'Lluna brillant', event_id: lunarEvent.id },
    });
    expect(onCreated).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('keeps the modal open and shows the server error when publishing fails', async () => {
    mockFetch(() => problemResponse(403, 'ACCOUNT_SUSPENDED'));
    const { onClose, onCreated } = await renderModal(true);

    await fireEvent.changeText(screen.getByLabelText('La teva publicació'), 'Intent fallit');
    await fireEvent.press(screen.getByRole('button', { name: 'Publica' }));

    expect(await screen.findByRole('alert')).toBeOnTheScreen();
    expect(onCreated).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('calls onClose when pressing the close button', async () => {
    const { onClose } = await renderModal(true);

    await fireEvent.press(screen.getByRole('button', { name: 'Tanca' }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
