import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { AppError } from '../../../shared/errors';
import { clearTokens, saveTokens } from '../../auth/tokenStorage';
import { fetchRecommendedZones, type RecommendedZone } from './recommendedZones';

// SecureStore is native: an in-memory store stands in for the device keychain.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

beforeEach(async () => {
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
});

afterEach(async () => {
  await clearTokens();
  jest.restoreAllMocks();
});

function mockFetch(response: () => Response) {
  return jest.spyOn(globalThis, 'fetch').mockImplementation(async () => response());
}

function sent(spy: jest.SpyInstance) {
  const request = spy.mock.calls[0][0] as Request;
  return { url: new URL(request.url), method: request.method, request };
}

const near = { latitude: 41.4045, longitude: 2.1712 };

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
const montseny: RecommendedZone = {
  id: '7a9b1c20-1d2e-4f30-8a41-5b6c7d8e9f02',
  name: 'Montseny',
  latitude: 41.77,
  longitude: 2.43,
  distance_km: 45.1,
  cloud_coverage: 40,
  light_pollution: 'medium',
  recommendation_score: 64,
};

describe('fetchRecommendedZones (TG-72, criterion 3)', () => {
  it('returns the zones in the order of the API, not sorted by the client', async () => {
    mockFetch(() => jsonResponse([montsec, montseny]));

    await expect(fetchRecommendedZones(near)).resolves.toEqual([montsec, montseny]);
  });

  it('asks GET /api/observation-zones/recommended with lat and lon', async () => {
    const spy = mockFetch(() => jsonResponse([]));

    await expect(fetchRecommendedZones(near)).resolves.toEqual([]);

    const { url, method } = sent(spy);
    expect(method).toBe('GET');
    expect(url.pathname).toBe('/api/observation-zones/recommended');
    expect(Number(url.searchParams.get('lat'))).toBe(41.4045);
    expect(Number(url.searchParams.get('lon'))).toBe(2.1712);
  });

  it('sends at (the observation time) when it is given, besides lat and lon', async () => {
    const spy = mockFetch(() => jsonResponse([]));

    await fetchRecommendedZones({ ...near, at: '2026-12-13T21:00:00Z' });

    const { url } = sent(spy);
    expect(url.searchParams.get('at')).toBe('2026-12-13T21:00:00Z');
    expect(Number(url.searchParams.get('lat'))).toBe(41.4045);
    expect(Number(url.searchParams.get('lon'))).toBe(2.1712);
  });

  it('does not send at when it is not given: the forecast is for now', async () => {
    const spy = mockFetch(() => jsonResponse([]));

    await fetchRecommendedZones(near);

    expect(sent(spy).url.searchParams.has('at')).toBe(false);
  });

  it('does not send radius_km: the UI does not use it', async () => {
    const spy = mockFetch(() => jsonResponse([]));

    await fetchRecommendedZones(near);

    expect(sent(spy).url.searchParams.has('radius_km')).toBe(false);
  });

  it('sends the token of the session: the endpoint is private', async () => {
    const spy = mockFetch(() => jsonResponse([]));

    await fetchRecommendedZones(near);

    expect(sent(spy).request.headers.get('Authorization')).toBe('Bearer access-1');
  });

  it('without a stored session fails with INVALID_SESSION and does not call the API', async () => {
    await clearTokens();
    const spy = mockFetch(() => jsonResponse([]));

    const failure = await fetchRecommendedZones(near).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ code: 'INVALID_SESSION', status: 401, retryable: false });
    expect(spy).not.toHaveBeenCalled();
  });

  it('rejects with a non-retryable INVALID_RESPONSE when a 200 comes without a body', async () => {
    mockFetch(() => new Response(null, { status: 200 }));

    const failure = await fetchRecommendedZones(near).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({
      kind: 'http',
      code: 'INVALID_RESPONSE',
      status: 200,
      retryable: false,
    });
  });

  it('throws a retryable AppError when the service is unavailable', async () => {
    mockFetch(() => problemResponse(503, 'SERVICE_UNAVAILABLE'));

    const failure = await fetchRecommendedZones(near).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ code: 'SERVICE_UNAVAILABLE', status: 503, retryable: true });
  });

  it('throws a final AppError for an invalid parameter', async () => {
    mockFetch(() => problemResponse(422, 'VALIDATION_ERROR'));

    await expect(fetchRecommendedZones(near)).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      status: 422,
      retryable: false,
    });
  });
});
