import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';

import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { deferredResponse } from '../../../../__mocks__/pendingResponses';
import { EVENT_ID, makePost } from '../../../../__mocks__/posts';
import i18n from '../../../shared/i18n';
import { saveTokens } from '../../auth/tokenStorage';
import { EventPosts } from './EventPosts';

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

/** Same id as the author of `makePost`: those posts are the ones of the session. */
const ME = {
  id: '01a1bd9a-0000-7000-8000-0000000000aa',
  email: 'ana@example.com',
  display_name: 'Ana',
  avatar_url: null,
  preferred_language: 'ca',
  role: 'user',
};
const BRU = { id: '01a1bd9a-0000-7000-8000-0000000000bb', name: 'Bru' };
const PHOTO = '/media/posts/a.jpg';

type Answer = (request: Request) => Response | Promise<Response>;
interface Routes {
  posts: Answer;
  best?: Answer;
  vote?: Answer;
}

/** `/api/users/me` answers with ME; the rest goes to the posts, the best photo or the vote. */
function mockApi(routes: Routes) {
  const votes: { method: string; body: unknown }[] = [];
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const { pathname } = new URL(request.url);
    if (pathname === '/api/users/me') return jsonResponse(ME);
    if (pathname.endsWith('/best-photo'))
      return routes.best ? routes.best(request) : jsonResponse({ post: null });
    if (pathname.endsWith('/photo-vote')) {
      const text = await request.clone().text();
      votes.push({ method: request.method, body: text ? JSON.parse(text) : undefined });
      return routes.vote ? routes.vote(request) : new Response(null, { status: 204 });
    }
    return routes.posts(request);
  });
  return votes;
}

function page(...items: ReturnType<typeof makePost>[]) {
  return jsonResponse({ items, next_cursor: null });
}

let client: QueryClient;

async function renderPosts() {
  return render(
    <QueryClientProvider client={client}>
      <EventPosts eventId={EVENT_ID} />
    </QueryClientProvider>,
  );
}

function chip(postNumber: number) {
  return screen.getByTestId(`photo-vote-${makePost(postNumber).id}`);
}

beforeEach(async () => {
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  await i18n.changeLanguage('ca');
});

afterEach(() => {
  client.clear();
  jest.restoreAllMocks();
});

describe('EventPosts: vote for the best photo (TG-67)', () => {
  it('offers the vote on photos of others, with their votes, and only the count on mine', async () => {
    mockApi({
      posts: () =>
        page(
          makePost(2, { author: BRU, image_url: PHOTO, votes_count: 1 }),
          makePost(1, { image_url: PHOTO, votes_count: 2 }),
          makePost(3, { author: BRU }),
        ),
    });
    await renderPosts();

    await waitFor(() => expect(chip(2)).toBeTruthy());
    expect(screen.getByRole('checkbox', { name: 'Vota' })).not.toBeChecked();
    expect(screen.getByText('1 vot')).toBeTruthy();
    expect(screen.getByText('2 vots')).toBeTruthy();
    // Mine has no chip, and a post without photo has no vote at all.
    expect(screen.getAllByRole('checkbox', { name: 'Vota' })).toHaveLength(1);
    expect(screen.queryByTestId(`photo-vote-${makePost(3).id}`)).toBeNull();
  });

  it('shows my vote at once, sends it and reads the list again', async () => {
    const { response, answer } = deferredResponse();
    const voted = makePost(2, { author: BRU, image_url: PHOTO, votes_count: 1, voted_by_me: true });
    let listed = 0;
    const votes = mockApi({
      posts: () => {
        listed += 1;
        return listed === 1 ? page(makePost(2, { author: BRU, image_url: PHOTO })) : page(voted);
      },
      vote: () => response,
    });
    await renderPosts();
    await waitFor(() => expect(chip(2)).toBeTruthy());

    await fireEvent.press(chip(2));

    // At once: before the server answers (the list waits for a running read to stop first).
    await waitFor(() => expect(chip(2)).toBeChecked());
    expect(screen.getByText('1 vot')).toBeTruthy();
    answer(new Response(null, { status: 204 }));
    await waitFor(() => expect(listed).toBe(2));
    expect(votes).toEqual([{ method: 'PUT', body: { post_id: makePost(2).id } }]);
  });

  it('moves my vote from one photo to another', async () => {
    const { response, answer } = deferredResponse();
    mockApi({
      posts: () =>
        page(
          makePost(2, { author: BRU, image_url: PHOTO, votes_count: 1, voted_by_me: true }),
          makePost(4, { author: BRU, image_url: PHOTO }),
        ),
      vote: () => response,
    });
    await renderPosts();
    await waitFor(() => expect(chip(4)).toBeTruthy());

    await fireEvent.press(chip(4));

    await waitFor(() => expect(chip(4)).toBeChecked());
    expect(chip(2)).not.toBeChecked();
    answer(new Response(null, { status: 204 }));
    await waitFor(() => expect(chip(4)).not.toBeDisabled());
  });

  it('withdraws my vote when I press it again', async () => {
    const votes = mockApi({
      posts: () =>
        page(makePost(2, { author: BRU, image_url: PHOTO, votes_count: 1, voted_by_me: true })),
    });
    await renderPosts();
    await waitFor(() => expect(chip(2)).toBeChecked());

    await fireEvent.press(chip(2));

    await waitFor(() => expect(votes).toEqual([{ method: 'DELETE', body: undefined }]));
  });

  it('goes back as it was and says why when the vote is refused', async () => {
    mockApi({
      posts: () => page(makePost(2, { author: BRU, image_url: PHOTO })),
      vote: () => problemResponse(422, 'PHOTO_VOTE_NO_IMAGE'),
    });
    await renderPosts();
    await waitFor(() => expect(chip(2)).toBeTruthy());

    await fireEvent.press(chip(2));

    expect(await screen.findByText('Aquesta publicació no té foto.')).toBeTruthy();
    expect(chip(2)).not.toBeChecked();
    expect(screen.getByText('0 vots')).toBeTruthy();
  });

  it('reads a refused vote out on Android and iOS too (TG-858)', async () => {
    mockApi({
      posts: () => page(makePost(2, { author: BRU, image_url: PHOTO })),
      vote: () => problemResponse(422, 'PHOTO_VOTE_NO_IMAGE'),
    });
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    announce.mockClear();
    await renderPosts();
    await waitFor(() => expect(chip(2)).toBeTruthy());

    await fireEvent.press(chip(2));

    const error = await screen.findByText('Aquesta publicació no té foto.');
    expect(error.props.accessibilityLiveRegion).toBe('polite');
    expect(announce).toHaveBeenCalledWith('Aquesta publicació no té foto.');
  });

  it('highlights the best photo with its author and votes', async () => {
    const best = makePost(2, { author: BRU, image_url: PHOTO, votes_count: 3 });
    mockApi({ posts: () => page(best), best: () => jsonResponse({ post: best }) });
    await renderPosts();

    expect(await screen.findByRole('header', { name: 'Millor foto' })).toBeTruthy();
    expect(screen.getByText('De Bru · 3 vots')).toBeTruthy();
    expect(screen.getAllByLabelText('Foto de la publicació de Bru')).toHaveLength(2);
  });

  it('names a best photo without profile name as the post does, never with the email', async () => {
    const nameless = { id: '01a1bd9a-0000-7000-8000-0000000000cc', name: null };
    const best = makePost(5, { author: nameless, image_url: PHOTO, votes_count: 1 });
    mockApi({ posts: () => page(best), best: () => jsonResponse({ post: best }) });
    await renderPosts();

    expect(await screen.findByText('De Usuari/a #0000cc · 1 vot')).toBeTruthy();
  });

  it('shows no best photo while no photo has votes', async () => {
    mockApi({ posts: () => page(makePost(2, { author: BRU, image_url: PHOTO })) });
    await renderPosts();
    await waitFor(() => expect(chip(2)).toBeTruthy());

    expect(screen.queryByTestId('best-photo')).toBeNull();
  });

  it('says when the best photo cannot be read and reads it again on request', async () => {
    // Review of PR #286: the error is not hidden; the posts are still there.
    const best = makePost(2, { author: BRU, image_url: PHOTO, votes_count: 3 });
    let asked = 0;
    mockApi({
      posts: () => page(best),
      best: () => {
        asked += 1;
        return asked === 1 ? problemResponse(404, 'EVENT_NOT_FOUND') : jsonResponse({ post: best });
      },
    });
    // jest-expo already mocks it: spying on it keeps the calls of earlier tests.
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    announce.mockClear();
    await renderPosts();

    const error = await screen.findByText("No s'ha pogut carregar la millor foto.");
    // Read out: a polite live region on Android, an announcement on iOS.
    expect(error.props.accessibilityLiveRegion).toBe('polite');
    expect(announce).toHaveBeenCalledWith("No s'ha pogut carregar la millor foto.");
    // The visible text is the accessible name (WCAG 2.5.3), and it is not the retry of the
    // screen around it.
    const retry = screen.getByRole('button', { name: 'Torna a carregar la millor foto' });
    expect(within(retry).getByText('Torna a carregar la millor foto')).toBeTruthy();
    await fireEvent.press(retry);

    expect(await screen.findByRole('header', { name: 'Millor foto' })).toBeTruthy();
    expect(screen.queryByText("No s'ha pogut carregar la millor foto.")).toBeNull();
  });

  it('sends two votes in a row in order, so the last one is the one kept', async () => {
    // Review of PR #286: each chip has its mutation; they share one queue per event.
    const first = deferredResponse();
    const votes = mockApi({
      posts: () =>
        page(
          makePost(2, { author: BRU, image_url: PHOTO }),
          makePost(4, { author: BRU, image_url: PHOTO }),
        ),
      vote: () => (votes.length === 1 ? first.response : new Response(null, { status: 204 })),
    });
    await renderPosts();
    await waitFor(() => expect(chip(4)).toBeTruthy());

    await fireEvent.press(chip(2));
    await waitFor(() => expect(votes).toHaveLength(1));
    await fireEvent.press(chip(4));

    // The second waits for the first to be answered.
    expect(votes).toHaveLength(1);
    first.answer(new Response(null, { status: 204 }));
    await waitFor(() => expect(votes).toHaveLength(2));
    expect(votes.map((vote) => vote.body)).toEqual([
      { post_id: makePost(2).id },
      { post_id: makePost(4).id },
    ]);
  });
});
