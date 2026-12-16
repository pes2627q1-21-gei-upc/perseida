import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Dimensions, Platform, StyleSheet } from 'react-native';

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

const LABEL = 'Vincula a un esdeveniment (opcional)';
const NONE_SELECTED = `${LABEL}: Cap esdeveniment seleccionat`;

type Json = NonNullable<ReturnType<typeof screen.toJSON>>;

/** Document-order position of the first host node that matches, to check the field order. */
function position(match: (props: Record<string, unknown>, text: string) => boolean): number {
  const nodes: { props: Record<string, unknown>; text: string }[] = [];
  const textOf = (n: Json | string): string =>
    typeof n === 'string'
      ? n
      : Array.isArray(n)
        ? n.map(textOf).join('')
        : (n.children ?? []).map((c) => textOf(c as Json | string)).join('');
  const walk = (n: Json | string | null) => {
    if (!n || typeof n === 'string') return;
    if (Array.isArray(n)) return n.forEach(walk);
    nodes.push({ props: n.props as Record<string, unknown>, text: textOf(n) });
    (n.children ?? []).forEach((c) => walk(c as Json | string));
  };
  walk(screen.toJSON());
  const index = nodes.findIndex((n) => match(n.props, n.text));
  if (index < 0) throw new Error('node not found in the rendered tree');
  return index;
}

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
  eventId?: string,
) {
  await render(
    <QueryClientProvider client={client}>
      <NewPostModal visible={visible} onClose={onClose} onCreated={onCreated} eventId={eventId} />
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
  it('TG-943 shows the event selector closed, with no event chips (replaces the pills)', async () => {
    mockFetch(() => jsonResponse(makePost(1), 201));
    await renderModal(true);

    const trigger = screen.getByRole('button', { name: NONE_SELECTED });
    expect(trigger.props.accessibilityState?.expanded).toBe(false);
    expect(screen.queryByRole('button', { name: 'Cap esdeveniment' })).toBeNull();
    expect(screen.queryByRole('button', { name: `${LABEL}: ${lunarEvent.title}` })).toBeNull();
    expect(screen.queryByRole('radio')).toBeNull();
  });

  it('TG-943 orders the fields: text, add photo, link to an event, publish', async () => {
    mockFetch(() => jsonResponse(makePost(1), 201));
    await renderModal(true);

    const text = position((p) => p.accessibilityLabel === 'La teva publicació');
    const photo = position((p) => p.accessibilityLabel === 'Afegeix una foto' || false);
    const label = position((p, t) => t === 'Vincula a un esdeveniment (opcional)' && !p.onPress);
    const select = position(
      (p, t) => p.accessibilityRole === 'button' && t === 'Cap esdeveniment seleccionat',
    );
    const publish = position((p) => p.accessibilityLabel === 'Publica' || false);
    expect(text).toBeLessThan(photo);
    expect(photo).toBeLessThan(label);
    expect(label).toBeLessThan(select);
    expect(select).toBeLessThan(publish);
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
    expect(screen.getByRole('button', { name: NONE_SELECTED })).toBeOnTheScreen();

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

    await fireEvent.press(screen.getByRole('button', { name: NONE_SELECTED }));
    await fireEvent.press(screen.getByRole('radio', { name: lunarEvent.title }));
    expect(screen.getByRole('button', { name: `${LABEL}: ${lunarEvent.title}` })).toBeOnTheScreen();

    // Back to «Cap esdeveniment» from the dropdown.
    await fireEvent.press(screen.getByRole('button', { name: `${LABEL}: ${lunarEvent.title}` }));
    await fireEvent.press(screen.getByRole('radio', { name: 'Cap esdeveniment' }));
    expect(screen.getByRole('button', { name: NONE_SELECTED })).toBeOnTheScreen();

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

    await fireEvent.press(screen.getByRole('button', { name: NONE_SELECTED }));
    await fireEvent.press(screen.getByRole('radio', { name: lunarEvent.title }));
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

  it('TG-950 starts with the event of the eventId prop chosen and publishes linked to it', async () => {
    const calls = mockFetch(() => jsonResponse(makePost(3), 201));
    await renderModal(true, jest.fn(), jest.fn(), lunarEvent.id);

    expect(screen.getByRole('button', { name: `${LABEL}: ${lunarEvent.title}` })).toBeOnTheScreen();
    await fireEvent.changeText(
      screen.getByLabelText('La teva publicació'),
      'Des de l’esdeveniment',
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Publica' }));

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toMatchObject({
      method: 'POST',
      pathname: '/api/posts',
      body: { text: 'Des de l’esdeveniment', event_id: lunarEvent.id },
    });
  });

  it('TG-950 lets the person change the preselected event or remove it', async () => {
    const calls = mockFetch(() => jsonResponse(makePost(3), 201));
    await renderModal(true, jest.fn(), jest.fn(), lunarEvent.id);

    await fireEvent.press(screen.getByRole('button', { name: `${LABEL}: ${lunarEvent.title}` }));
    await fireEvent.press(screen.getByRole('radio', { name: 'Cap esdeveniment' }));
    expect(screen.getByRole('button', { name: NONE_SELECTED })).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText('La teva publicació'), 'Sense vincle');
    await fireEvent.press(screen.getByRole('button', { name: 'Publica' }));

    await waitFor(() => expect(calls).toHaveLength(1));
    expect((calls[0]?.body as Record<string, unknown>).event_id).toBeUndefined();
  });

  it('handles missing events data gracefully offering only «Cap esdeveniment»', async () => {
    mockUseMapEvents.mockReturnValue({ data: undefined, isLoading: true, isError: false });
    await renderModal(true);

    await fireEvent.press(screen.getByRole('button', { name: NONE_SELECTED }));

    expect(screen.getAllByRole('radio')).toHaveLength(1);
    expect(screen.getByRole('radio', { name: 'Cap esdeveniment' })).toBeOnTheScreen();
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

  describe('Escape on the web (TG-943 review)', () => {
    type Handler = (event: unknown) => void;
    let capture: Handler[];
    let bubbling: Handler[];

    // The Modal of react-native-web closes on a `keyup` listener of `document` in the bubbling
    // phase (ModalContent.js); jest renders the native Modal, so that listener is reproduced here
    // and wired to the same onRequestClose. The window dispatches capture handlers first.
    beforeEach(() => {
      jest.replaceProperty(Platform, 'OS', 'web');
      capture = [];
      bubbling = [];
      const win = globalThis as unknown as Record<string, unknown>;
      const w = win.window as Record<string, unknown>;
      // The jest window has no listeners of its own: a minimal pair stands in.
      w.addEventListener = (type: string, h: Handler, o?: unknown) => {
        if (type === 'keyup' && (o === true || (o as { capture?: boolean })?.capture))
          capture.push(h);
      };
      w.removeEventListener = (type: string, h: Handler, o?: unknown) => {
        if (type === 'keyup' && (o === true || (o as { capture?: boolean })?.capture))
          capture = capture.filter((x) => x !== h);
      };
      Object.defineProperty(globalThis, 'document', {
        configurable: true,
        value: {
          addEventListener: (type: string, h: Handler) => type === 'keyup' && bubbling.push(h),
          removeEventListener: (type: string, h: Handler) => {
            if (type === 'keyup') bubbling = bubbling.filter((x) => x !== h);
          },
        },
      });
    });

    afterEach(() => {
      Reflect.deleteProperty(globalThis, 'document');
      const w = (globalThis as unknown as { window: Record<string, unknown> }).window;
      // Left as no-ops: the unmount of the render cleans up after this hook.
      w.addEventListener = () => undefined;
      w.removeEventListener = () => undefined;
    });

    async function pressEscape() {
      let stopped = false;
      const event = { key: 'Escape', stopPropagation: () => (stopped = true) };
      capture.forEach((h) => h(event));
      if (!stopped && screen.root) {
        // The Modal listener: close through onRequestClose.
        bubbling.forEach(() => undefined);
        await fireEvent(screen.root, 'requestClose');
      }
      return stopped;
    }

    it('Escape with the event list open closes only the list, not the modal', async () => {
      const { onClose } = await renderModal(true);
      await fireEvent.press(screen.getByRole('button', { name: NONE_SELECTED }));
      expect(screen.getAllByRole('radio').length).toBeGreaterThan(0);

      const stopped = await act(async () => pressEscape());

      expect(stopped).toBe(true);
      expect(screen.queryAllByRole('radio')).toHaveLength(0);
      expect(onClose).not.toHaveBeenCalled();
    });

    it('Escape with the list closed reaches the document, so the modal closes', async () => {
      const { onClose } = await renderModal(true);

      const stopped = await act(async () => pressEscape());

      expect(stopped).toBe(false);
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it('offers one «Cancel·la» control and closes through it or the Modal request', async () => {
    const { onClose } = await renderModal(true);

    expect(screen.getAllByRole('button', { name: 'Cancel·la' })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Tanca' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel·la' }));
    expect(onClose).toHaveBeenCalledTimes(1);

    expect(screen.root).not.toBeNull();
    if (screen.root) await fireEvent(screen.root, 'requestClose');
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('caps the ScrollView height below the window height and lists all 20 events in the dropdown with PostForm', async () => {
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

    await fireEvent.press(screen.getByRole('button', { name: NONE_SELECTED }));
    expect(screen.getByRole('radio', { name: 'Cap esdeveniment' })).toBeOnTheScreen();
    for (const event of manyEvents) {
      expect(screen.getByRole('radio', { name: event.title })).toBeOnTheScreen();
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
