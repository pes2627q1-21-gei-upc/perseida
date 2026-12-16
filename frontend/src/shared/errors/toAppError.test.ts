import { jsonResponse, problemResponse } from '../../../__mocks__/apod';
import { AppError, isAppError } from './AppError';
import { NETWORK_ERROR_CODE, networkError, problemToAppError, toAppError } from './toAppError';

describe('toAppError', () => {
  it('keeps code, status and correlation id from a problem+json response', async () => {
    const error = await toAppError(problemResponse(404, 'EVENT_NOT_FOUND'));

    expect(error).toBeInstanceOf(AppError);
    expect(error.kind).toBe('http');
    expect(error.code).toBe('EVENT_NOT_FOUND');
    expect(error.status).toBe(404);
    expect(error.correlationId).toBe('5c0e0b8e-6d57-4f7b-9d0e-0d6a1f6f4c11');
  });

  it('never exposes the technical detail of the server', async () => {
    const error = await toAppError(problemResponse(500, 'INTERNAL_ERROR'));

    expect(error.message).toBe('INTERNAL_ERROR');
    expect(JSON.stringify(error)).not.toContain('technical detail');
  });

  it('maps per-field validation errors and drops malformed entries', async () => {
    const error = await toAppError(
      problemResponse(422, 'VALIDATION_ERROR', {
        errors: [{ field: 'name', message: 'Field required', type: 'missing' }, { field: 1 }, 'x'],
      }),
    );

    expect(error.fieldErrors).toEqual([
      { field: 'name', message: 'Field required', type: 'missing' },
    ]);
  });

  it('falls back to HTTP_<status> when the body is not a problem', async () => {
    const error = await toAppError(new Response('<html>bad gateway</html>', { status: 502 }));

    expect(error.code).toBe('HTTP_502');
    expect(error.correlationId).toBeUndefined();
  });

  it('falls back to HTTP_<status> when the JSON body is malformed or has no code', async () => {
    const broken = new Response('{not json', {
      status: 500,
      headers: { 'content-type': 'application/problem+json' },
    });

    expect((await toAppError(broken)).code).toBe('HTTP_500');
    expect((await toAppError(jsonResponse({ code: '' }, 400))).code).toBe('HTTP_400');
    expect((await toAppError(jsonResponse(['x'], 400))).code).toBe('HTTP_400');
  });

  it('falls back to HTTP_<status> when there is no content-type or the JSON body is null', async () => {
    const withoutBody = await toAppError(new Response(null, { status: 503 }));
    const nullBody = await toAppError(jsonResponse(null, 500));

    expect(withoutBody.code).toBe('HTTP_503');
    expect(nullBody.code).toBe('HTTP_500');
    expect(nullBody.correlationId).toBeUndefined();
  });

  it.each([
    [400, false],
    [401, false],
    [404, false],
    [408, true],
    [422, false],
    [429, true],
    [500, true],
    [503, true],
  ])('marks status %i as retryable=%s', async (status, retryable) => {
    const error = await toAppError(problemResponse(status, 'ANY_CODE'));

    expect(error.retryable).toBe(retryable);
  });
});

describe('networkError', () => {
  it('is a retryable network AppError without status', () => {
    const error = networkError();

    expect(error.kind).toBe('network');
    expect(error.code).toBe(NETWORK_ERROR_CODE);
    expect(error.status).toBeUndefined();
    expect(error.retryable).toBe(true);
    expect(isAppError(error)).toBe(true);
  });

  it('isAppError rejects other values', () => {
    expect(isAppError(new Error('x'))).toBe(false);
    expect(isAppError(undefined)).toBe(false);
  });
});

describe('the current version of a STALE_WRITE (TG-66 #790)', () => {
  const current = {
    id: '7d3f8c1e-2b4a-4e6f-9a1b-3c5d7e9f1a2b',
    title: 'Perseides des del Montsec',
    updated_at: '2026-12-04T10:00:00Z',
  };

  it('keeps the current extension of the problem, with the rest of the information', async () => {
    const error = await toAppError(problemResponse(409, 'STALE_WRITE', { current }));

    expect(error.current).toEqual(current);
    expect(error.code).toBe('STALE_WRITE');
    expect(error.status).toBe(409);
    expect(error.correlationId).toBe('5c0e0b8e-6d57-4f7b-9d0e-0d6a1f6f4c11');
    expect(error.retryable).toBe(false);
  });

  it('keeps it also from an already parsed problem (a WebSocket error frame)', () => {
    const error = problemToAppError({ code: 'STALE_WRITE', current }, 409);

    expect(error.current).toEqual(current);
  });

  it('has no current when the problem brings none', async () => {
    const error = await toAppError(problemResponse(409, 'STALE_WRITE'));

    expect(error.current).toBeUndefined();
  });

  it('still never exposes the technical detail of the server', async () => {
    const error = await toAppError(problemResponse(409, 'STALE_WRITE', { current }));

    expect(JSON.stringify(error)).not.toContain('technical detail');
  });

  it('can be built with a current', () => {
    const error = new AppError({ kind: 'http', code: 'STALE_WRITE', retryable: false, current });

    expect(error.current).toBe(current);
  });
});
