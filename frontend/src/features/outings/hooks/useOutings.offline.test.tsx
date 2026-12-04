// TG-66 criteria 2, 3 and 4: the writes of the outings without connection go to the outbox.
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { jsonResponse } from '../../../../__mocks__/apod';
import { myOuting, otherOuting, outingPage } from '../../../../__mocks__/outings';
import { mockUserProfile } from '../../../../__mocks__/profile';
import { enqueue } from '../../../shared/offline/outbox';
import { saveTokens } from '../../auth/tokenStorage';
import { currentUserKeys } from '../../auth/hooks/useCurrentUser';
import { outingKeys, useCreateOuting, useDeleteOuting, useUpdateOuting } from './useOutings';

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

// The engine has its own tests: here only what the hooks hand it is checked.
jest.mock('../../../shared/offline/outbox', () => ({
  ...jest.requireActual('../../../shared/offline/outbox'),
  enqueue: jest.fn(async () => null),
}));

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const USER_ID = mockUserProfile.id;
const listKey = outingKeys.list({ mine: true });
const detailKey = outingKeys.detail(myOuting.id);

const draft = {
  title: 'Perseides',
  description: '',
  starts_at: '2099-08-12T20:00:00Z',
  ends_at: '2099-08-13T02:00:00Z',
  location: { latitude: 42.05, longitude: 0.73 },
};

let client: QueryClient;
let fetchSpy: jest.SpyInstance;
let answer: (request: Request) => Response | Promise<Response>;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const enqueued = () => jest.mocked(enqueue).mock.calls;
const sent = () => fetchSpy.mock.calls.map(([input]) => input as Request);

/** `value` is an ISO time with zone taken between `before` and now. */
function expectDeviceTime(value: unknown, before: number) {
  expect(typeof value).toBe('string');
  const time = Date.parse(value as string);
  expect(new Date(time).toISOString()).toBe(value);
  expect(time).toBeGreaterThanOrEqual(before);
  expect(time).toBeLessThanOrEqual(Date.now());
}

beforeEach(async () => {
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  client.setQueryData(currentUserKeys.me(), mockUserProfile);
  client.setQueryData(detailKey, myOuting);
  client.setQueryData(listKey, {
    pages: [outingPage([myOuting, otherOuting])],
    pageParams: [undefined],
  });
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  answer = () => jsonResponse(myOuting);
  fetchSpy = jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (input) => answer(input as Request));
});

afterEach(() => {
  onlineManager.setOnline(true);
  client.clear();
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

describe('useCreateOuting without connection (TG-66)', () => {
  it('online, sends the outing with a client_id and queues nothing', async () => {
    answer = () => jsonResponse(myOuting, 201);
    const { result } = await renderHook(() => useCreateOuting(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync(draft);
    });

    const [request] = sent().filter((r) => r.method === 'POST');
    const body = await request!.json();
    expect(body).toEqual({ ...draft, client_id: expect.stringMatching(UUID) });
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('offline, queues an outing.create keyed by its client_id and calls no API', async () => {
    onlineManager.setOnline(false);
    const { result } = await renderHook(() => useCreateOuting(), { wrapper });

    await act(async () => {
      result.current.mutate(draft);
    });

    await waitFor(() => expect(enqueue).toHaveBeenCalledTimes(1));
    const [userId, operation] = enqueued()[0]!;
    expect(userId).toBe(USER_ID);
    expect(operation).toEqual({
      kind: 'outing.create',
      resourceKey: expect.stringMatching(UUID),
      payload: { ...draft, client_id: operation.resourceKey },
      idempotencyKey: operation.resourceKey,
    });
    expect(sent()).toHaveLength(0);
  });

  it('online, queues it when the call fails for the network', async () => {
    answer = () => {
      throw new TypeError('Network request failed');
    };
    const { result } = await renderHook(() => useCreateOuting(), { wrapper });

    await act(async () => {
      result.current.mutate(draft);
    });

    await waitFor(() => expect(enqueue).toHaveBeenCalledTimes(1));
    const [request] = sent().filter((r) => r.method === 'POST');
    const sentBody = await request!.json();
    const [, operation] = enqueued()[0]!;
    // The same client_id: if the first request did reach the server, it is not created twice.
    expect(operation).toMatchObject({
      kind: 'outing.create',
      resourceKey: sentBody.client_id,
      idempotencyKey: sentBody.client_id,
      payload: { ...draft, client_id: sentBody.client_id },
    });
  });
});

describe('useUpdateOuting without connection (TG-66)', () => {
  it('online, sends the changes with client_updated_at and queues nothing', async () => {
    const before = Date.now();
    const { result } = await renderHook(() => useUpdateOuting(myOuting.id), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({ title: 'Nou' });
    });

    const [request] = sent().filter((r) => r.method === 'PATCH');
    const body = await request!.json();
    expect(body).toEqual({ title: 'Nou', client_updated_at: expect.any(String) });
    expectDeviceTime(body.client_updated_at, before);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('offline, queues an outing.update and shows the change in the detail at once', async () => {
    onlineManager.setOnline(false);
    const before = Date.now();
    const { result } = await renderHook(() => useUpdateOuting(myOuting.id), { wrapper });

    await act(async () => {
      result.current.mutate({ title: 'Nou' });
    });

    await waitFor(() => expect(enqueue).toHaveBeenCalledTimes(1));
    const [userId, operation] = enqueued()[0]!;
    expect(userId).toBe(USER_ID);
    expect(operation).toMatchObject({
      kind: 'outing.update',
      resourceKey: myOuting.id,
      payload: { title: 'Nou', client_updated_at: expect.any(String) },
    });
    expectDeviceTime(operation.payload.client_updated_at, before);
    expect(client.getQueryData(detailKey)).toEqual({ ...myOuting, title: 'Nou' });
    expect(sent()).toHaveLength(0);
  });

  it('online, queues it when the call fails for the network', async () => {
    answer = () => {
      throw new TypeError('Network request failed');
    };
    const { result } = await renderHook(() => useUpdateOuting(myOuting.id), { wrapper });

    await act(async () => {
      result.current.mutate({ title: 'Nou' });
    });

    await waitFor(() => expect(enqueue).toHaveBeenCalledTimes(1));
    expect(enqueued()[0]![1]).toMatchObject({
      kind: 'outing.update',
      resourceKey: myOuting.id,
      payload: { title: 'Nou', client_updated_at: expect.any(String) },
    });
  });
});

describe('useDeleteOuting without connection (TG-66)', () => {
  it('online, deletes it with client_updated_at and queues nothing', async () => {
    answer = () => new Response(null, { status: 204 });
    const before = Date.now();
    const { result } = await renderHook(() => useDeleteOuting(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync(myOuting.id);
    });

    const [request] = sent().filter((r) => r.method === 'DELETE');
    const url = new URL(request!.url);
    expect(url.pathname).toBe(`/api/outings/${myOuting.id}`);
    expectDeviceTime(url.searchParams.get('client_updated_at'), before);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('offline, queues an outing.delete and takes it out of the detail and the lists', async () => {
    onlineManager.setOnline(false);
    const before = Date.now();
    const { result } = await renderHook(() => useDeleteOuting(), { wrapper });

    await act(async () => {
      result.current.mutate(myOuting.id);
    });

    await waitFor(() => expect(enqueue).toHaveBeenCalledTimes(1));
    const [userId, operation] = enqueued()[0]!;
    expect(userId).toBe(USER_ID);
    expect(operation).toMatchObject({
      kind: 'outing.delete',
      resourceKey: myOuting.id,
      payload: { client_updated_at: expect.any(String) },
    });
    expectDeviceTime(operation.payload.client_updated_at, before);
    expect(client.getQueryData(detailKey)).toBeUndefined();
    expect(client.getQueryData(listKey)).toEqual({
      pages: [outingPage([otherOuting])],
      pageParams: [undefined],
    });
    expect(sent()).toHaveLength(0);
  });

  it('online, queues it when the call fails for the network', async () => {
    answer = () => {
      throw new TypeError('Network request failed');
    };
    const { result } = await renderHook(() => useDeleteOuting(), { wrapper });

    await act(async () => {
      result.current.mutate(myOuting.id);
    });

    await waitFor(() => expect(enqueue).toHaveBeenCalledTimes(1));
    expect(enqueued()[0]![1]).toMatchObject({
      kind: 'outing.delete',
      resourceKey: myOuting.id,
      payload: { client_updated_at: expect.any(String) },
    });
  });
});
