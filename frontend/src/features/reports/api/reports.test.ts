import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { makeReport, makeReportPage } from '../../../../__mocks__/reports';
import { AppError } from '../../../shared/errors';
import { saveTokens } from '../../auth/tokenStorage';
import { createReport, listReports, resolveReport } from './reports';

// SecureStore is native: an in-memory store stands in for the device keychain.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

const REPORT_ID = makeReport(1).id;

interface Call {
  method: string;
  url: URL;
  auth: string | null;
  body: unknown;
}

/** Records every request and answers with `respond`. */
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

/** A 2xx with no body: openapi-fetch gives no data for it. */
function emptyOk() {
  return new Response(null, { status: 200, headers: { 'Content-Length': '0' } });
}

beforeEach(async () => {
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('listReports (TG-80 criteris 5 i 6)', () => {
  it('asks for the pending reports by default, with the session token and no cursor', async () => {
    const page = makeReportPage([makeReport(1)]);
    const calls = mockFetch(() => jsonResponse(page));

    await expect(listReports({})).resolves.toEqual(page);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.method).toBe('GET');
    expect(calls[0]?.url.pathname).toBe('/api/admin/reports');
    expect(calls[0]?.url.searchParams.get('status')).toBe('pending');
    expect(calls[0]?.url.searchParams.has('content_type')).toBe(false);
    expect(calls[0]?.url.searchParams.has('cursor')).toBe(false);
    expect(calls[0]?.auth).toBe('Bearer access-1');
  });

  it('sends the status, the type of content and the cursor as query parameters', async () => {
    const calls = mockFetch(() => jsonResponse(makeReportPage([])));

    await listReports({ status: 'dismissed', contentType: 'direct_message', cursor: 'c1' });

    expect(calls[0]?.url.searchParams.get('status')).toBe('dismissed');
    expect(calls[0]?.url.searchParams.get('content_type')).toBe('direct_message');
    expect(calls[0]?.url.searchParams.get('cursor')).toBe('c1');
  });

  it('fails with a final INVALID_RESPONSE when a 2xx has no body', async () => {
    mockFetch(() => emptyOk());

    await expect(listReports({})).rejects.toMatchObject({
      kind: 'http',
      code: 'INVALID_RESPONSE',
      status: 200,
      retryable: false,
    });
  });

  it('turns a problem+json into an AppError with its stable code', async () => {
    mockFetch(() => problemResponse(403, 'INSUFFICIENT_ROLE'));

    const failure = await listReports({}).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ code: 'INSUFFICIENT_ROLE', status: 403 });
  });
});

describe('resolveReport (TG-80 criteri 7)', () => {
  it.each(['reviewed', 'dismissed'] as const)(
    'patches the report with the status %s and returns it',
    async (status) => {
      const resolved = makeReport(1, { status });
      const calls = mockFetch(() => jsonResponse(resolved));

      await expect(resolveReport(REPORT_ID, status)).resolves.toEqual(resolved);

      expect(calls).toHaveLength(1);
      expect(calls[0]?.method).toBe('PATCH');
      expect(calls[0]?.url.pathname).toBe(`/api/admin/reports/${REPORT_ID}`);
      expect(calls[0]?.body).toEqual({ status });
      expect(calls[0]?.auth).toBe('Bearer access-1');
    },
  );

  it('fails with a final INVALID_RESPONSE when a 2xx has no body', async () => {
    mockFetch(() => emptyOk());

    await expect(resolveReport(REPORT_ID, 'reviewed')).rejects.toMatchObject({
      kind: 'http',
      code: 'INVALID_RESPONSE',
      status: 200,
      retryable: false,
    });
  });

  it('turns the 409 of an already resolved report into an AppError with its code', async () => {
    mockFetch(() => problemResponse(409, 'REPORT_ALREADY_RESOLVED'));

    const failure = await resolveReport(REPORT_ID, 'dismissed').catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({
      kind: 'http',
      code: 'REPORT_ALREADY_RESOLVED',
      status: 409,
      retryable: false,
    });
  });
});

describe('createReport (TG-80 criteri 1)', () => {
  const CONTENT_ID = makeReport(1).content_id;

  it('posts the report with the snake_case body and the session token, and returns it', async () => {
    const created = makeReport(1, { details: 'Molesta' });
    const calls = mockFetch(() => jsonResponse(created, 201));

    await expect(
      createReport({
        contentType: 'post',
        contentId: CONTENT_ID,
        reason: 'harassment',
        details: 'Molesta',
      }),
    ).resolves.toEqual(created);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.method).toBe('POST');
    expect(calls[0]?.url.pathname).toBe('/api/reports');
    expect(calls[0]?.auth).toBe('Bearer access-1');
    expect(calls[0]?.body).toEqual({
      content_type: 'post',
      content_id: CONTENT_ID,
      reason: 'harassment',
      details: 'Molesta',
    });
  });

  it('does not send the details when there are none', async () => {
    const calls = mockFetch(() => jsonResponse(makeReport(1), 201));

    await createReport({ contentType: 'chat_message', contentId: CONTENT_ID, reason: 'spam' });

    expect(calls[0]?.body).toEqual({
      content_type: 'chat_message',
      content_id: CONTENT_ID,
      reason: 'spam',
    });
    expect(calls[0]?.body).not.toHaveProperty('details');
  });

  it('fails with a final INVALID_RESPONSE when a 2xx has no body', async () => {
    mockFetch(() => emptyOk());

    await expect(
      createReport({ contentType: 'outing', contentId: CONTENT_ID, reason: 'other' }),
    ).rejects.toMatchObject({
      kind: 'http',
      code: 'INVALID_RESPONSE',
      status: 200,
      retryable: false,
    });
  });

  it.each([
    [404, 'REPORTED_CONTENT_NOT_FOUND'],
    [409, 'ALREADY_REPORTED'],
    [422, 'CANNOT_REPORT_OWN_CONTENT'],
    [422, 'REPORT_DETAILS_TOO_LONG'],
    [422, 'VALIDATION_ERROR'],
    [401, 'UNAUTHENTICATED'],
  ])('turns the %s %s problem+json into an AppError with its stable code', async (status, code) => {
    mockFetch(() => problemResponse(status, code));

    const failure = await createReport({
      contentType: 'direct_message',
      contentId: CONTENT_ID,
      reason: 'offensive',
    }).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ kind: 'http', code, status, retryable: false });
  });
});
