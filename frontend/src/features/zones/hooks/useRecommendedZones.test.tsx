import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { clearTokens, saveTokens } from '../../auth/tokenStorage';
import type { RecommendedZone } from '../api/recommendedZones';
import { useRecommendedZones, zoneKeys } from './useRecommendedZones';

// SecureStore is native: an in-memory store stands in for the device keychain.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(async () => {
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
});

afterEach(async () => {
  await clearTokens();
  client.clear();
  jest.restoreAllMocks();
});

function mockFetch(response: () => Response) {
  return jest.spyOn(globalThis, 'fetch').mockImplementation(async () => response());
}

function searchOf(spy: jest.SpyInstance, call: number) {
  return new URL((spy.mock.calls[call][0] as Request).url).searchParams;
}

const near = { latitude: 41.4045, longitude: 2.1712 };
const far = { latitude: 42.05, longitude: 0.73 };

const montsec: RecommendedZone = {
  id: '3f0c2a52-6b1d-4e0e-9a55-0c1d2e3f4a51',
  name: 'Montsec',
  latitude: 42.05,
  longitude: 0.73,
  distance_km: 142.5,
  cloud_coverage: 12,
  light_pollution: 'low',
  recommendation_score: 91,
};

describe('useRecommendedZones (TG-72, criterion 3)', () => {
  it('asks for nothing while there is no position', async () => {
    const spy = mockFetch(() => jsonResponse([montsec]));

    const { result } = await renderHook(() => useRecommendedZones(null), { wrapper });

    expect(result.current.fetchStatus).toBe('idle');
    expect(result.current.data).toBeUndefined();
    expect(spy).not.toHaveBeenCalled();
  });

  it('loads the zones around the position', async () => {
    const spy = mockFetch(() => jsonResponse([montsec]));

    const { result } = await renderHook(() => useRecommendedZones(near), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual([montsec]);
    const search = searchOf(spy, 0);
    expect(Number(search.get('lat'))).toBe(near.latitude);
    expect(Number(search.get('lon'))).toBe(near.longitude);
  });

  it('keys the query by the coordinates, under zoneKeys', async () => {
    mockFetch(() => jsonResponse([montsec]));

    const { result } = await renderHook(() => useRecommendedZones(near), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    const keys = client
      .getQueryCache()
      .getAll()
      .map((query) => query.queryKey);
    expect(keys).toHaveLength(1);
    expect(keys[0]).toEqual(zoneKeys.recommended(near));
    expect(JSON.stringify(keys[0])).toContain(String(near.latitude));
    expect(JSON.stringify(keys[0])).toContain(String(near.longitude));
  });

  it('uses a different query key for a different position', () => {
    expect(zoneKeys.recommended(near)).not.toEqual(zoneKeys.recommended(far));
    expect(zoneKeys.recommended(null)).not.toEqual(zoneKeys.recommended(near));
  });

  it('asks again when the position changes', async () => {
    const spy = mockFetch(() => jsonResponse([montsec]));

    const { result, rerender } = await renderHook(
      ({ position }: { position: typeof near }) => useRecommendedZones(position),
      { wrapper, initialProps: { position: near } },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    await rerender({ position: far });

    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    expect(Number(searchOf(spy, 1).get('lat'))).toBe(far.latitude);
    expect(Number(searchOf(spy, 1).get('lon'))).toBe(far.longitude);
  });

  it('passes at (the observation time) to the client', async () => {
    const spy = mockFetch(() => jsonResponse([montsec]));

    const { result } = await renderHook(() => useRecommendedZones(near, '2026-12-13T21:00:00Z'), {
      wrapper,
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(searchOf(spy, 0).get('at')).toBe('2026-12-13T21:00:00Z');
  });

  it('does not send at when the hook has none', async () => {
    const spy = mockFetch(() => jsonResponse([montsec]));

    const { result } = await renderHook(() => useRecommendedZones(near), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(searchOf(spy, 0).has('at')).toBe(false);
  });

  it('uses a different query key for a different at', () => {
    const a = '2026-12-13T21:00:00Z';
    const b = '2026-12-14T21:00:00Z';
    expect(zoneKeys.recommended(near, a)).not.toEqual(zoneKeys.recommended(near, b));
    expect(zoneKeys.recommended(near, a)).not.toEqual(zoneKeys.recommended(near));
    expect(JSON.stringify(zoneKeys.recommended(near, a))).toContain(a);
  });

  it('asks again when at changes', async () => {
    const spy = mockFetch(() => jsonResponse([montsec]));

    const { result, rerender } = await renderHook(
      ({ at }: { at: string }) => useRecommendedZones(near, at),
      { wrapper, initialProps: { at: '2026-12-13T21:00:00Z' } },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    await rerender({ at: '2026-12-14T21:00:00Z' });

    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    expect(searchOf(spy, 0).get('at')).toBe('2026-12-13T21:00:00Z');
    expect(searchOf(spy, 1).get('at')).toBe('2026-12-14T21:00:00Z');
  });

  it('starts asking once the position arrives', async () => {
    const spy = mockFetch(() => jsonResponse([montsec]));

    const { result, rerender } = await renderHook(
      ({ position }: { position: typeof near | null }) => useRecommendedZones(position),
      { wrapper, initialProps: { position: null as typeof near | null } },
    );
    expect(spy).not.toHaveBeenCalled();

    await rerender({ position: near });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('retries once when the error is transient, and then succeeds', async () => {
    const responses = [
      () => problemResponse(503, 'SERVICE_UNAVAILABLE'),
      () => jsonResponse([montsec]),
    ];
    const spy = mockFetch(() => (responses.shift() as () => Response)());

    const { result } = await renderHook(() => useRecommendedZones(near), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual([montsec]);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('retries only once: a second transient failure is exposed as AppError', async () => {
    const spy = mockFetch(() => problemResponse(503, 'SERVICE_UNAVAILABLE'));

    const { result } = await renderHook(() => useRecommendedZones(near), { wrapper });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toMatchObject({ code: 'SERVICE_UNAVAILABLE', retryable: true });
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('does not retry a final error', async () => {
    const spy = mockFetch(() => problemResponse(422, 'VALIDATION_ERROR'));

    const { result } = await renderHook(() => useRecommendedZones(near), { wrapper });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toMatchObject({ code: 'VALIDATION_ERROR', retryable: false });
    expect(spy).toHaveBeenCalledTimes(1);
  });

  describe('freshness of 5 minutes', () => {
    const start = new Date('2026-11-22T10:00:00Z');
    const later = (ms: number) => new Date(start.getTime() + ms);

    afterEach(() => jest.useRealTimers());

    it('does not ask again within 5 minutes, but does once they are over', async () => {
      jest.useFakeTimers({ now: start, advanceTimers: true });
      const spy = mockFetch(() => jsonResponse([montsec]));
      const first = await renderHook(() => useRecommendedZones(near), { wrapper });
      await waitFor(() => expect(first.result.current.isSuccess).toBe(true));

      await first.unmount();

      jest.setSystemTime(later(5 * 60 * 1000 - 1000));
      const second = await renderHook(() => useRecommendedZones(near), { wrapper });
      await waitFor(() => expect(second.result.current.isSuccess).toBe(true));
      expect(second.result.current.isStale).toBe(false);
      expect(spy).toHaveBeenCalledTimes(1);

      await second.unmount();

      jest.setSystemTime(later(5 * 60 * 1000 + 1000));
      const third = await renderHook(() => useRecommendedZones(near), { wrapper });
      await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
      expect(third.result.current.data).toEqual([montsec]);
    });
  });
});
