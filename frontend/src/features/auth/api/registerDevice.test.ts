import { problemResponse } from '../../../../__mocks__/apod';
import { AppError } from '../../../shared/errors';
import { registerDevice } from './registerDevice';

afterEach(() => {
  jest.restoreAllMocks();
});

describe('registerDevice (TG-73 criterion 13)', () => {
  it('posts the FCM token and the android platform with the access token as Bearer', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(JSON.stringify({ id: 'd-1', platform: 'android' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    );

    await registerDevice('access-1', 'fcm-token-1');

    const request = fetchSpy.mock.calls[0][0] as Request;
    expect(request.method).toBe('POST');
    expect(request.url).toBe('http://api.test/api/devices');
    expect(request.headers.get('Authorization')).toBe('Bearer access-1');
    expect(await request.json()).toEqual({ token: 'fcm-token-1', platform: 'android' });
  });

  it('turns a problem+json failure into an AppError with its code', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => problemResponse(401, 'INVALID_SESSION'));

    const error = await registerDevice('access-1', 't').catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe('INVALID_SESSION');
  });

  it('turns a network failure into an AppError', async () => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      throw new TypeError('Network request failed');
    });

    const error = await registerDevice('access-1', 't').catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).kind).toBe('network');
  });
});
