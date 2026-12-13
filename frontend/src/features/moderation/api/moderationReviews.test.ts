import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import {
  makeModerationReview,
  makeModerationReviewPage,
} from '../../../../__mocks__/moderationReviews';
import { AppError } from '../../../shared/errors';
import { saveTokens } from '../../auth/tokenStorage';
import { listModerationReviews, resolveModerationReview } from './moderationReviews';

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

interface Call {
  method: string;
  url: URL;
  auth: string | null;
  body: unknown;
}

function mockFetch(respond: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const text = await request.text();
    const call = {
      method: request.method,
      url: new URL(request.url),
      auth: request.headers.get('authorization'),
      body: text ? JSON.parse(text) : undefined,
    };
    calls.push(call);
    return respond(call);
  });
  return calls;
}

beforeEach(async () => {
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('listModerationReviews (TG-812 criteri 2)', () => {
  it('requests /api/admin/moderation-reviews with session token and no filters by default', async () => {
    const page = makeModerationReviewPage([makeModerationReview(1)]);
    const calls = mockFetch(() => jsonResponse(page));

    const result = await listModerationReviews({});

    expect(result).toEqual(page);
    expect(calls[0]?.method).toBe('GET');
    expect(calls[0]?.url.pathname).toBe('/api/admin/moderation-reviews');
    expect(calls[0]?.url.searchParams.get('content_type')).toBeNull();
    expect(calls[0]?.url.searchParams.get('cursor')).toBeNull();
    expect(calls[0]?.auth).toBe('Bearer access-1');
  });

  it('sends content_type and cursor when provided', async () => {
    const page = makeModerationReviewPage([makeModerationReview(2)], 'cur-2');
    const calls = mockFetch(() => jsonResponse(page));

    await listModerationReviews({ contentType: 'chat_message', cursor: 'cur-1' });

    expect(calls[0]?.url.searchParams.get('content_type')).toBe('chat_message');
    expect(calls[0]?.url.searchParams.get('cursor')).toBe('cur-1');
  });

  it('throws INVALID_RESPONSE when a 2xx response has no body', async () => {
    mockFetch(() => new Response(null, { status: 200, headers: { 'Content-Length': '0' } }));

    await expect(listModerationReviews({})).rejects.toMatchObject({
      kind: 'http',
      code: 'INVALID_RESPONSE',
      status: 200,
    });
  });

  it('converts problem+json 403 into AppError', async () => {
    mockFetch(() => problemResponse(403, 'INSUFFICIENT_ROLE'));

    await expect(listModerationReviews({})).rejects.toBeInstanceOf(AppError);
    await expect(listModerationReviews({})).rejects.toMatchObject({
      code: 'INSUFFICIENT_ROLE',
      status: 403,
      retryable: false,
    });
  });
});

describe('resolveModerationReview (TG-812 criteris 3 i 4)', () => {
  it.each(['approve', 'reject'] as const)(
    'sends PATCH /api/admin/moderation-reviews/{id} with decision %s',
    async (decision) => {
      const calls = mockFetch(() => new Response(null, { status: 204 }));

      await resolveModerationReview(42, decision);

      expect(calls[0]?.method).toBe('PATCH');
      expect(calls[0]?.url.pathname).toBe('/api/admin/moderation-reviews/42');
      expect(calls[0]?.body).toEqual({ decision });
      expect(calls[0]?.auth).toBe('Bearer access-1');
    },
  );

  it('converts problem+json 409 MODERATION_REVIEW_CONFLICT into AppError', async () => {
    mockFetch(() => problemResponse(409, 'MODERATION_REVIEW_CONFLICT'));

    await expect(resolveModerationReview(42, 'approve')).rejects.toMatchObject({
      code: 'MODERATION_REVIEW_CONFLICT',
      status: 409,
      retryable: false,
    });
  });
});
