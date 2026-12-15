// TG-66: the executors of the posts send what the outbox kept, with the same API functions.
import { jsonResponse, problemResponse } from '../../../__mocks__/apod';
import { EVENT_ID, makePost } from '../../../__mocks__/posts';
import { queryClient } from '../../shared/api/queryClient';
import { AppError } from '../../shared/errors';
import {
  type OutboxEntry,
  type OutboxExecutor,
  registerExecutor,
} from '../../shared/offline/outbox';
import { saveTokens } from '../auth/tokenStorage';
import { feedKeys } from './hooks/useFeed';
import { postKeys } from './hooks/usePosts';
import { registerPostExecutors } from './outbox';

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

jest.mock('../../shared/offline/outbox', () => ({
  ...jest.requireActual('../../shared/offline/outbox'),
  registerExecutor: jest.fn(),
}));

const CLIENT_ID = '0b9c6f3e-6c1d-4a39-9d55-1f2a3b4c5d6e';
const AT = '2099-07-02T09:30:00.000Z';
const POST = makePost(1);
const OTHER = makePost(2);

let fetchSpy: jest.SpyInstance;
let answer: (request: Request) => Response;

function entry(kind: string, resourceKey: string, payload: Record<string, unknown>): OutboxEntry {
  return {
    id: 1,
    userId: 'u1',
    kind,
    resourceKey,
    payload,
    idempotencyKey: null,
    clientUpdatedAt: AT,
    status: 'sending',
    errorCode: null,
    attempts: 0,
    createdAt: AT,
  };
}

/** The executor registered for `kind`. */
function executor(kind: string): OutboxExecutor {
  const call = jest.mocked(registerExecutor).mock.calls.find(([registered]) => registered === kind);
  expect(call).toBeDefined();
  return call![1];
}

const sent = () => fetchSpy.mock.calls.map(([input]) => input as Request);

beforeEach(async () => {
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  answer = () => jsonResponse(POST);
  fetchSpy = jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (input) => answer(input as Request));
  registerPostExecutors();
});

afterEach(() => {
  queryClient.clear();
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

describe('registerPostExecutors (TG-66)', () => {
  it('registers the create, the update and the delete of a post', () => {
    const kinds = jest.mocked(registerExecutor).mock.calls.map(([kind]) => kind);

    expect(kinds).toEqual(expect.arrayContaining(['post.create', 'post.update', 'post.delete']));
  });

  it('post.create sends the kept text, with its client_id, to the posts of the event', async () => {
    answer = () => jsonResponse(POST, 201);

    await executor('post.create').send(
      entry('post.create', CLIENT_ID, { event_id: EVENT_ID, text: 'Hola', client_id: CLIENT_ID }),
    );

    const [request] = sent();
    expect(request!.method).toBe('POST');
    expect(new URL(request!.url).pathname).toBe(`/api/events/${EVENT_ID}/posts`);
    expect(request!.headers.get('Authorization')).toBe('Bearer access-1');
    expect(await request!.json()).toEqual({ text: 'Hola', client_id: CLIENT_ID });
  });

  it('post.create without event_id sends the kept text and client_id to the general feed', async () => {
    answer = () => jsonResponse(POST, 201);

    await executor('post.create').send(
      entry('post.create', CLIENT_ID, { text: 'Hola', client_id: CLIENT_ID }),
    );

    const [request] = sent();
    expect(request!.method).toBe('POST');
    expect(new URL(request!.url).pathname).toBe('/api/posts');
    expect(request!.headers.get('Authorization')).toBe('Bearer access-1');
    expect(await request!.json()).toEqual({ text: 'Hola', client_id: CLIENT_ID });
  });

  it('post.update sends the kept text, with client_updated_at, to the post', async () => {
    await executor('post.update').send(
      entry('post.update', POST.id, { event_id: EVENT_ID, text: 'Nou', client_updated_at: AT }),
    );

    const [request] = sent();
    expect(request!.method).toBe('PATCH');
    expect(new URL(request!.url).pathname).toBe(`/api/posts/${POST.id}`);
    expect(await request!.json()).toEqual({ text: 'Nou', client_updated_at: AT });
  });

  it('post.delete deletes the post with the client_updated_at it kept', async () => {
    answer = () => new Response(null, { status: 204 });

    await executor('post.delete').send(
      entry('post.delete', POST.id, { event_id: EVENT_ID, client_updated_at: AT }),
    );

    const [request] = sent();
    const url = new URL(request!.url);
    expect(request!.method).toBe('DELETE');
    expect(url.pathname).toBe(`/api/posts/${POST.id}`);
    expect(url.searchParams.get('client_updated_at')).toBe(AT);
  });

  it('rejects with the AppError of the server, for the engine to decide', async () => {
    answer = () => problemResponse(403, 'POST_FORBIDDEN');

    const error = await executor('post.delete')
      .send(entry('post.delete', POST.id, { event_id: EVENT_ID, client_updated_at: AT }))
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'POST_FORBIDDEN' });
  });

  it('post.update invalidates the list of the posts of its event, like the hook', () => {
    const keys = executor('post.update').invalidates(
      entry('post.update', POST.id, { event_id: EVENT_ID }),
    );

    expect(keys).toEqual([postKeys.list(EVENT_ID), feedKeys.feed()]);
  });

  it('post.create without event_id invalidates the general feed', () => {
    const keys = executor('post.create').invalidates(
      entry('post.create', CLIENT_ID, { text: 'Hola', client_id: CLIENT_ID }),
    );

    expect(keys).toEqual([feedKeys.feed()]);
  });

  it('post.create with event_id invalidates both the event list and the general feed', () => {
    const keys = executor('post.create').invalidates(
      entry('post.create', CLIENT_ID, { event_id: EVENT_ID, text: 'Hola', client_id: CLIENT_ID }),
    );

    expect(keys).toEqual(expect.arrayContaining([postKeys.list(EVENT_ID), feedKeys.feed()]));
    expect(keys).toHaveLength(2);
  });

  it('post.delete also reads the best photo of its event again, like the hook (TG-857)', () => {
    const keys = executor('post.delete').invalidates(
      entry('post.delete', POST.id, { event_id: EVENT_ID }),
    );

    expect(keys).toEqual([postKeys.list(EVENT_ID), feedKeys.feed(), postKeys.best(EVENT_ID)]);
  });

  it.each(['post.update', 'post.delete'])(
    '%s puts the post as it is now on the server in the list of its event after a STALE_WRITE',
    (kind) => {
      const current = makePost(1, { text: 'Canviat abans', edited_at: AT });
      queryClient.setQueryData(postKeys.list(EVENT_ID), {
        pages: [{ items: [POST, OTHER], next_cursor: null }],
        pageParams: [undefined],
      });

      executor(kind).onStale!(
        entry(kind, POST.id, { event_id: EVENT_ID, client_updated_at: AT }),
        current,
      );

      const list = queryClient.getQueryData<{ pages: { items: unknown[] }[] }>(
        postKeys.list(EVENT_ID),
      );
      expect(list?.pages.flatMap((page) => page.items)).toEqual([current, OTHER]);
    },
  );
});

describe('a stale delete of a post (TG-66, review of the PR 3)', () => {
  it('invalidates the list of its event, so the post the delete took out comes back', () => {
    queryClient.setQueryData(postKeys.list(EVENT_ID), {
      pages: [{ items: [OTHER], next_cursor: null }],
      pageParams: [undefined],
    });

    executor('post.delete').onStale!(
      entry('post.delete', POST.id, { event_id: EVENT_ID, client_updated_at: AT }),
      makePost(1, { text: 'Canviat abans', edited_at: AT }),
    );

    expect(queryClient.getQueryState(postKeys.list(EVENT_ID))?.isInvalidated).toBe(true);
  });
});

describe('a STALE_WRITE whose current post has no id (TG-66, review of the PR 3)', () => {
  it.each(['post.update', 'post.delete'])(
    '%s keeps the list and invalidates it, to read it again',
    (kind) => {
      const list = {
        pages: [{ items: [POST, OTHER], next_cursor: null }],
        pageParams: [undefined],
      };
      queryClient.setQueryData(postKeys.list(EVENT_ID), list);

      executor(kind).onStale!(entry(kind, POST.id, { event_id: EVENT_ID, client_updated_at: AT }), {
        text: 'Sense id',
      });

      expect(queryClient.getQueryData(postKeys.list(EVENT_ID))).toEqual(list);
      expect(queryClient.getQueryState(postKeys.list(EVENT_ID))?.isInvalidated).toBe(true);
    },
  );
});

describe('a STALE_WRITE of a post in a list of several pages (TG-66, review of the PR 3)', () => {
  it('changes only that post, wherever it is, and leaves the rest as they were', () => {
    const third = makePost(3);
    queryClient.setQueryData(postKeys.list(EVENT_ID), {
      pages: [
        { items: [OTHER], next_cursor: 'c1' },
        { items: [POST, third], next_cursor: null },
      ],
      pageParams: [undefined, 'c1'],
    });
    const current = makePost(1, { text: 'Canviat abans', edited_at: AT });

    executor('post.update').onStale!(
      entry('post.update', POST.id, { event_id: EVENT_ID, client_updated_at: AT }),
      current,
    );

    expect(queryClient.getQueryData(postKeys.list(EVENT_ID))).toEqual({
      pages: [
        { items: [OTHER], next_cursor: 'c1' },
        { items: [current, third], next_cursor: null },
      ],
      pageParams: [undefined, 'c1'],
    });
  });
});

describe('a post edited or deleted from the feed (TG-860, task #910)', () => {
  const seedFeed = () =>
    queryClient.setQueryData(feedKeys.feed(), {
      pages: [{ items: [POST, OTHER], next_cursor: null }],
      pageParams: [undefined],
    });

  it.each(['post.update', 'post.delete'])('%s without event only invalidates the feed', (kind) => {
    const keys = executor(kind).invalidates(entry(kind, POST.id, {}));

    expect(keys).toEqual([feedKeys.feed()]);
  });

  it.each(['post.update', 'post.delete'])(
    '%s puts the post as it is now on the server in the feed after a STALE_WRITE',
    (kind) => {
      const current = makePost(1, { text: 'Canviat abans', edited_at: AT });
      seedFeed();

      executor(kind).onStale!(entry(kind, POST.id, { client_updated_at: AT }), current);

      const feed = queryClient.getQueryData<{ pages: { items: unknown[] }[] }>(feedKeys.feed());
      expect(feed?.pages.flatMap((page) => page.items)).toEqual([current, OTHER]);
    },
  );

  it.each(['post.update', 'post.delete'])(
    '%s reads the feed again when the STALE_WRITE brings no post',
    (kind) => {
      seedFeed();

      executor(kind).onStale!(entry(kind, POST.id, { client_updated_at: AT }), null);

      expect(queryClient.getQueryState(feedKeys.feed())?.isInvalidated).toBe(true);
    },
  );
});
