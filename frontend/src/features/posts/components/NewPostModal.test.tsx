import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Dimensions, StyleSheet, Platform } from 'react-native';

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

function findHostNodeByType(
  node: ReturnType<typeof screen.toJSON>,
  type: string,
): { props?: Record<string, unknown> } | null {
  if (!node || typeof node === 'string') return null;
  if (Array.isArray(node)) {
    for (const child of node) {
      const match = findHostNodeByType(child, type);
      if (match) return match;
    }
    return null;
  }
  if (node.type === type) return node as { props?: Record<string, unknown> };
  for (const child of node.children ?? []) {
    const match = findHostNodeByType(child as ReturnType<typeof screen.toJSON>, type);
    if (match) return match;
  }
  return null;
}

function mockFetch(respond: (call: Call) => Response | Promise<Response>) {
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

async function renderModal(
  visible: boolean,
  onClose = jest.fn(),
  onCreated: jest.Mock | undefined = jest.fn(),
) {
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
  it('uses only aria-pressed for the event chips on the web (TG-666)', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    mockFetch(() => jsonResponse(makePost(1), 201));
    await renderModal(true);

    const chip = screen.getByRole('button', { name: 'Cap esdeveniment' });
    expect(chip.props['aria-pressed']).toBe(true);
    expect(chip.props.accessibilityState?.selected).toBeUndefined();
  });

  it('lets a tap on a button work while the keyboard is open', async () => {
    mockFetch(() => jsonResponse(makePost(1), 201));
    await renderModal(true);

    const scroll = findHostNodeByType(screen.toJSON(), 'RCTScrollView');
    expect(scroll?.props?.keyboardShouldPersistTaps).toBe('handled');
  });

  it('returns null without mounting when visible is false (TG-671)', async () => {
    await renderModal(false);

    expect(screen.toJSON()).toBeNull();
  });

  it('publishes a general post without an event and calls onCreated and onClose', async () => {
    const created = makePost(1, { text: 'Cel espectacular' });
    const calls = mockFetch(() => jsonResponse(created, 201));
    const { onClose, onCreated } = await renderModal(true);

    expect(screen.getByText('Nova publicació')).toBeOnTheScreen();
    expect(screen.getByText('Vincula a un esdeveniment (opcional)')).toBeOnTheScreen();
    const noEventChip = screen.getByRole('button', { name: 'Cap esdeveniment' });
    expect(noEventChip.props['aria-pressed']).toBe(true);
    expect(noEventChip.props.accessibilityState).toEqual({ selected: true });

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

  it('links an optional event and allows clearing back to no event', async () => {
    const created = makePost(2, { text: 'Sense vincle' });
    const calls = mockFetch(() => jsonResponse(created, 201));
    const { onClose } = await renderModal(true, jest.fn(), undefined);

    const noEventChip = () => screen.getByRole('button', { name: 'Cap esdeveniment' });
    const lunarChip = () => screen.getByRole('button', { name: lunarEvent.title });

    expect(lunarChip().props['aria-pressed']).toBe(false);
    expect(lunarChip().props.accessibilityState).toEqual({ selected: false });

    await fireEvent.press(lunarChip());
    expect(lunarChip().props['aria-pressed']).toBe(true);
    expect(lunarChip().props.accessibilityState).toEqual({ selected: true });
    expect(noEventChip().props['aria-pressed']).toBe(false);
    expect(noEventChip().props.accessibilityState).toEqual({ selected: false });

    // Deselect by pressing «Cap esdeveniment» again.
    await fireEvent.press(noEventChip());
    expect(noEventChip().props['aria-pressed']).toBe(true);
    expect(noEventChip().props.accessibilityState).toEqual({ selected: true });
    expect(lunarChip().props['aria-pressed']).toBe(false);

    await fireEvent.changeText(screen.getByLabelText('La teva publicació'), 'Sense vincle');
    await fireEvent.press(screen.getByRole('button', { name: 'Publica' }));

    await waitFor(() => expect(calls).toHaveLength(1));
    expect((calls[0]?.body as Record<string, unknown>).event_id).toBeUndefined();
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

  it('handles missing events data gracefully showing only «Cap esdeveniment»', async () => {
    mockUseMapEvents.mockReturnValue({ data: undefined, isLoading: true, isError: false });
    await renderModal(true);

    expect(screen.getByRole('button', { name: 'Cap esdeveniment' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: lunarEvent.title })).toBeNull();
    expect(screen.queryByRole('button', { name: launchEvent.title })).toBeNull();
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

  it('calls onClose on close button press and Modal onRequestClose', async () => {
    const { onClose } = await renderModal(true);

    await fireEvent.press(screen.getByRole('button', { name: 'Tanca' }));
    expect(onClose).toHaveBeenCalledTimes(1);

    expect(screen.root).not.toBeNull();
    if (screen.root) await fireEvent(screen.root, 'requestClose');
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('caps the ScrollView height below the window height and renders all 20 event chips with PostForm', async () => {
    const manyEvents = Array.from({ length: 20 }, (_, index) => ({
      ...launchEvent,
      id: `01950000-0000-7000-8000-0000000000${String(index + 1).padStart(2, '0')}`,
      title: `Esdeveniment ${index + 1}`,
      status: 'upcoming' as const,
    }));
    mockUseMapEvents.mockReturnValue({
      data: { active: [], upcoming: manyEvents, all: manyEvents },
      isLoading: false,
      isError: false,
    });

    await renderModal(true);

    const windowHeight = Dimensions.get('window').height;
    const scroll = findHostNodeByType(screen.toJSON(), 'RCTScrollView');
    expect(scroll).not.toBeNull();
    const flattened = StyleSheet.flatten(
      scroll?.props?.style as Parameters<typeof StyleSheet.flatten>[0],
    ) as { maxHeight?: unknown } | undefined;

    expect(typeof flattened?.maxHeight).toBe('number');
    expect(Number.isFinite(flattened?.maxHeight)).toBe(true);
    expect(flattened?.maxHeight as number).toBeGreaterThan(0);
    expect(flattened?.maxHeight as number).toBeLessThanOrEqual(windowHeight * 0.75);

    expect(screen.getByRole('button', { name: 'Cap esdeveniment' })).toBeOnTheScreen();
    for (const event of manyEvents) {
      expect(screen.getByRole('button', { name: event.title })).toBeOnTheScreen();
    }
    expect(screen.getByLabelText('La teva publicació')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Publica' })).toBeOnTheScreen();
  });

  it('reuses the same non-empty clientId across retries after a failed submission', async () => {
    const created = makePost(3, { text: 'Reintent idempotent' });
    let attempts = 0;
    const calls = mockFetch(() => {
      attempts += 1;
      if (attempts === 1) return Promise.reject(new TypeError('Network request failed'));
      return jsonResponse(created, 201);
    });
    const { onClose, onCreated } = await renderModal(true);

    await fireEvent.changeText(screen.getByLabelText('La teva publicació'), 'Reintent idempotent');
    await fireEvent.press(screen.getByRole('button', { name: 'Publica' }));

    expect(await screen.findByRole('alert')).toBeOnTheScreen();
    expect(onCreated).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Publica' }));

    await waitFor(() => expect(calls).toHaveLength(2));
    const firstClientId = (calls[0]?.body as Record<string, unknown> | undefined)?.client_id;
    const secondClientId = (calls[1]?.body as Record<string, unknown> | undefined)?.client_id;
    expect(typeof firstClientId).toBe('string');
    expect((firstClientId as string).length).toBeGreaterThan(0);
    expect(secondClientId).toBe(firstClientId);
    expect(onCreated).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
