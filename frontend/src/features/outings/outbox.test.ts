// TG-66: the executors of the outings send what the outbox kept, with the same API functions.
import { jsonResponse, problemResponse } from '../../../__mocks__/apod';
import { myOuting } from '../../../__mocks__/outings';
import { queryClient } from '../../shared/api/queryClient';
import { AppError } from '../../shared/errors';
import {
  type OutboxEntry,
  type OutboxExecutor,
  registerExecutor,
} from '../../shared/offline/outbox';
import { saveTokens } from '../auth/tokenStorage';
import { outingKeys } from './hooks/useOutings';
import { registerOutingExecutors } from './outbox';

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

const draft = {
  title: 'Perseides',
  description: '',
  starts_at: '2099-08-12T20:00:00Z',
  ends_at: '2099-08-13T02:00:00Z',
  location: { latitude: 42.05, longitude: 0.73 },
};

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
  answer = () => jsonResponse(myOuting);
  fetchSpy = jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (input) => answer(input as Request));
  registerOutingExecutors();
});

afterEach(() => {
  queryClient.clear();
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

describe('registerOutingExecutors (TG-66)', () => {
  it('registers the create, the update and the delete of an outing', () => {
    const kinds = jest.mocked(registerExecutor).mock.calls.map(([kind]) => kind);

    expect(kinds).toEqual(
      expect.arrayContaining(['outing.create', 'outing.update', 'outing.delete']),
    );
  });

  it('outing.create sends the kept outing, with its client_id, to POST /api/outings', async () => {
    answer = () => jsonResponse(myOuting, 201);

    await executor('outing.create').send(
      entry('outing.create', CLIENT_ID, { ...draft, client_id: CLIENT_ID }),
    );

    const [request] = sent();
    expect(request!.method).toBe('POST');
    expect(new URL(request!.url).pathname).toBe('/api/outings');
    expect(request!.headers.get('Authorization')).toBe('Bearer access-1');
    expect(await request!.json()).toEqual({ ...draft, client_id: CLIENT_ID });
  });

  it('outing.update sends the kept changes, with client_updated_at, to the outing', async () => {
    await executor('outing.update').send(
      entry('outing.update', myOuting.id, { title: 'Nou', client_updated_at: AT }),
    );

    const [request] = sent();
    expect(request!.method).toBe('PATCH');
    expect(new URL(request!.url).pathname).toBe(`/api/outings/${myOuting.id}`);
    expect(await request!.json()).toEqual({ title: 'Nou', client_updated_at: AT });
  });

  it('outing.delete deletes the outing with the client_updated_at it kept', async () => {
    answer = () => new Response(null, { status: 204 });

    await executor('outing.delete').send(
      entry('outing.delete', myOuting.id, { client_updated_at: AT }),
    );

    const [request] = sent();
    const url = new URL(request!.url);
    expect(request!.method).toBe('DELETE');
    expect(url.pathname).toBe(`/api/outings/${myOuting.id}`);
    expect(url.searchParams.get('client_updated_at')).toBe(AT);
  });

  it('rejects with the AppError of the server, for the engine to decide', async () => {
    answer = () => problemResponse(403, 'OUTING_FORBIDDEN');

    const error = await executor('outing.update')
      .send(entry('outing.update', myOuting.id, { title: 'Nou', client_updated_at: AT }))
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'OUTING_FORBIDDEN' });
  });

  it.each(['outing.create', 'outing.update', 'outing.delete'])(
    '%s invalidates every list and detail of the outings, like the hooks',
    (kind) => {
      const keys = executor(kind).invalidates(entry(kind, myOuting.id, {}));

      expect(keys).toEqual([outingKeys.all]);
    },
  );

  it.each(['outing.update', 'outing.delete'])(
    '%s puts the outing as it is now on the server in its detail after a STALE_WRITE',
    (kind) => {
      const current = { ...myOuting, title: 'Canviada per una altra', updated_at: AT };
      queryClient.setQueryData(outingKeys.detail(myOuting.id), myOuting);

      executor(kind).onStale!(entry(kind, myOuting.id, { client_updated_at: AT }), current);

      expect(queryClient.getQueryData(outingKeys.detail(myOuting.id))).toEqual(current);
    },
  );
});

describe('a stale delete of an outing (TG-66, review of the PR 3)', () => {
  it('invalidates the lists, so the outing the delete took out comes back to them', () => {
    const listKey = outingKeys.list({ mine: true });
    queryClient.setQueryData(listKey, { pages: [{ outings: [] }], pageParams: [undefined] });
    const current = { ...myOuting, title: 'Canviada per una altra', updated_at: AT };

    executor('outing.delete').onStale!(
      entry('outing.delete', myOuting.id, { client_updated_at: AT }),
      current,
    );

    expect(queryClient.getQueryState(listKey)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryData(outingKeys.detail(myOuting.id))).toEqual(current);
  });
});

describe('a STALE_WRITE whose current outing has no id (TG-66, review of the PR 3)', () => {
  it.each(['outing.update', 'outing.delete'])(
    '%s keeps the detail and invalidates it, to read it again',
    (kind) => {
      const detailKey = outingKeys.detail(myOuting.id);
      queryClient.setQueryData(detailKey, myOuting);

      executor(kind).onStale!(entry(kind, myOuting.id, { client_updated_at: AT }), {
        title: 'Sense id',
      });

      expect(queryClient.getQueryData(detailKey)).toEqual(myOuting);
      expect(queryClient.getQueryState(detailKey)?.isInvalidated).toBe(true);
    },
  );
});
