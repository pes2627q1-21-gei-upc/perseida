import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import {
  makeModerationReview,
  makeModerationReviewPage,
} from '../../../../__mocks__/moderationReviews';
import { pendingResponses } from '../../../../__mocks__/pendingResponses';
import { saveTokens } from '../../auth/tokenStorage';
import { formatEventDateTime } from '../../events/formatEvent';
import { mediaUrl } from '../../posts/postImage';
import { ModerationQueue } from './ModerationQueue';

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 1280, height: 800 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const QUEUE_PATH = '/api/admin/moderation-reviews';
const APPROVE = /^Aprova\b/;
const REJECT = /^Rebutja\b/;

let client: QueryClient;
const pending = pendingResponses();

interface Call {
  method: string;
  url: URL;
  body: unknown;
}

function mockApi(respond: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const text = await request.text();
    const call = {
      method: request.method,
      url: new URL(request.url),
      body: text ? JSON.parse(text) : undefined,
    };
    calls.push(call);
    return respond(call);
  });
  return calls;
}

function renderQueue() {
  return render(
    <QueryClientProvider client={client}>
      <SafeAreaProvider initialMetrics={SAFE_AREA}>
        <ModerationQueue />
      </SafeAreaProvider>
    </QueryClientProvider>,
  );
}

beforeEach(async () => {
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
});

afterEach(async () => {
  await pending.release();
  client.clear();
  jest.restoreAllMocks();
});

describe('ModerationQueue (TG-812 criteris 2, 3, 4 i 8)', () => {
  it('shows loading state while fetching the queue', async () => {
    mockApi(() => pending.neverAnswered());

    await renderQueue();

    expect(screen.getByLabelText('Carregant la cua de revisió')).toBeTruthy();
  });

  it('shows retryable error state and reloads on retry', async () => {
    let attempt = 0;
    mockApi(() => {
      attempt += 1;
      if (attempt <= 2) return problemResponse(503, 'SERVICE_UNAVAILABLE');
      return jsonResponse(makeModerationReviewPage([makeModerationReview(1)]));
    });

    await renderQueue();

    const retry = await screen.findByRole('button', { name: 'Torna-ho a provar' });
    await fireEvent.press(retry);

    expect(await screen.findByText('Contingut en revisió 1')).toBeTruthy();
  });

  it('shows empty state when there are no items awaiting review', async () => {
    mockApi(() => jsonResponse(makeModerationReviewPage([])));

    await renderQueue();

    expect(await screen.findByText('No hi ha contingut pendent de revisió.')).toBeTruthy();
  });

  it('renders review items with type, text, category, author (or anonymous), edit tag and date', async () => {
    const items = [
      makeModerationReview(1, {
        content_type: 'post',
        category: 'harassment',
        is_edit: true,
        author: { id: '00000000-0000-4000-9000-000000000001', display_name: 'Clara' },
      }),
      makeModerationReview(2, {
        content_type: 'direct_message',
        category: null,
        is_edit: false,
        author: { id: '00000000-0000-4000-9000-000000000002', display_name: null },
      }),
    ];
    mockApi(() => jsonResponse(makeModerationReviewPage(items)));

    await renderQueue();

    const rows = await screen.findAllByTestId('moderation-row');
    expect(rows).toHaveLength(2);

    const first = within(rows[0]!);
    expect(first.getByText('Publicació')).toBeTruthy();
    expect(first.getByText('Edició')).toBeTruthy();
    expect(first.getByText('Contingut en revisió 1')).toBeTruthy();
    expect(first.getByText(/harassment/)).toBeTruthy();
    expect(first.getByText('Clara')).toBeTruthy();
    expect(first.getByText(formatEventDateTime(items[0]!.flagged_at, 'ca'))).toBeTruthy();

    const second = within(rows[1]!);
    expect(second.getByText('Missatge directe')).toBeTruthy();
    expect(second.queryByText('Edició')).toBeNull();
    expect(second.getByText('Anònim')).toBeTruthy();
  });

  it('filters by one content type at a time and clears it with «Tots els tipus»', async () => {
    const calls = mockApi(() => jsonResponse(makeModerationReviewPage([makeModerationReview(1)])));

    await renderQueue();
    await screen.findByText('Contingut en revisió 1');

    const all = screen.getByRole('radio', { name: 'Tots els tipus' });
    expect(all).toBeChecked();
    await fireEvent.press(screen.getByRole('radio', { name: "Xat d'esdeveniment" }));

    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.url.pathname === QUEUE_PATH &&
            call.url.searchParams.get('content_type') === 'chat_message',
        ),
      ).toBe(true),
    );

    await fireEvent.press(screen.getByRole('radio', { name: 'Tots els tipus' }));
    await waitFor(() =>
      expect(calls[calls.length - 1]?.url.searchParams.get('content_type')).toBeNull(),
    );
  });

  it('loads the next page using next_cursor', async () => {
    const first = makeModerationReviewPage([makeModerationReview(1)], 'cur-1');
    const second = makeModerationReviewPage([makeModerationReview(2)], null);
    mockApi((call) =>
      jsonResponse(call.url.searchParams.get('cursor') === 'cur-1' ? second : first),
    );

    await renderQueue();
    expect(await screen.findByText('Contingut en revisió 1')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: "Carrega'n més" }));

    expect(await screen.findByText('Contingut en revisió 2')).toBeTruthy();
    expect(screen.queryByRole('button', { name: "Carrega'n més" })).toBeNull();
  });

  it('approves and rejects items, announces the result and shows inline error on 409', async () => {
    let conflict = false;
    const calls = mockApi((call) => {
      if (call.method === 'GET') {
        return jsonResponse(makeModerationReviewPage([makeModerationReview(1)]));
      }
      if (conflict) return problemResponse(409, 'MODERATION_REVIEW_CONFLICT');
      return new Response(null, { status: 204 });
    });

    await renderQueue();
    await screen.findByText('Contingut en revisió 1');

    await fireEvent.press(screen.getByRole('button', { name: APPROVE }));
    expect(await screen.findByText('Contingut aprovat i publicat.')).toBeTruthy();
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ decision: 'approve' });

    conflict = true;
    await fireEvent.press(screen.getByRole('button', { name: REJECT }));
    expect(
      await screen.findByText(
        "Aquest contingut ja no està pendent de revisió: s'ha resolt, esborrat o editat.",
      ),
    ).toBeTruthy();
    expect(screen.getByText('Contingut en revisió 1')).toBeTruthy();
  });

  it('does not offer retry on non-retryable 403 load error', async () => {
    mockApi(() => problemResponse(403, 'INSUFFICIENT_ROLE'));

    await renderQueue();

    expect(await screen.findByText('El teu rol no permet fer aquesta acció.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Torna-ho a provar' })).toBeNull();
  });

  it('shows 404 error on resolve and clears resolution feedback when changing filter', async () => {
    mockApi((call) => {
      if (call.method === 'GET') {
        return jsonResponse(makeModerationReviewPage([makeModerationReview(1)]));
      }
      return problemResponse(404, 'MODERATION_REVIEW_NOT_FOUND');
    });

    await renderQueue();
    await screen.findByText('Contingut en revisió 1');

    await fireEvent.press(screen.getByRole('button', { name: APPROVE }));
    const notFoundText =
      'Aquest contingut ja no és a la cua de revisió. Torna a carregar la llista.';
    expect(await screen.findByText(notFoundText)).toBeTruthy();

    await fireEvent.press(screen.getByRole('radio', { name: 'Publicació' }));
    await waitFor(() => expect(screen.queryByText(notFoundText)).toBeNull());
  });

  it('renders an accessible image only for items with a safe media image_url', async () => {
    const items = [
      makeModerationReview(1, { image_url: '/media/posts/flagged.jpg' }),
      makeModerationReview(2, { image_url: null }),
      makeModerationReview(3, { image_url: 'https://evil.test/flagged.jpg' }),
    ];
    mockApi(() => jsonResponse(makeModerationReviewPage(items)));

    await renderQueue();

    const rows = await screen.findAllByTestId('moderation-row');
    expect(rows).toHaveLength(3);

    const photo = within(rows[0]!).getByRole('image');
    expect(photo.props.source).toEqual({ uri: mediaUrl('/media/posts/flagged.jpg') });
    expect(photo.props.accessibilityLabel).toBeTruthy();

    expect(within(rows[1]!).queryByRole('image')).toBeNull();
    expect(within(rows[2]!).queryByRole('image')).toBeNull();
  });
});
