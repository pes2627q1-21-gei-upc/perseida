import { AppError } from '../../../shared/errors';
import * as tokenStorage from '../../auth/tokenStorage';
import { jsonResponse, mockPublicUser, problemResponse } from '../../../../__mocks__/profile';
import { getPublicUser } from '../api/getPublicUser';

afterEach(() => {
  jest.restoreAllMocks();
});

describe('getPublicUser (TG-669)', () => {
  const token = 'test-token-123';

  beforeEach(() => {
    jest
      .spyOn(tokenStorage, 'getTokens')
      .mockResolvedValue({ accessToken: token, refreshToken: 'test-refresh' });
  });

  it('sends GET /api/users/{id} with the session and returns the public data', async () => {
    let captured: Request | undefined;
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      captured = new Request(input, init);
      return jsonResponse(mockPublicUser);
    });

    const user = await getPublicUser(mockPublicUser.id);

    expect(user).toEqual(mockPublicUser);
    expect(captured?.method).toBe('GET');
    expect(captured?.headers.get('Authorization')).toBe(`Bearer ${token}`);
    expect(new URL(captured?.url ?? '').pathname).toBe(`/api/users/${mockPublicUser.id}`);
  });

  it('turns a 404 USER_NOT_FOUND into a non-retryable AppError', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => problemResponse(404, 'USER_NOT_FOUND'));

    const error = await getPublicUser('missing').catch((err: unknown) => err);

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'USER_NOT_FOUND', status: 404, retryable: false });
  });

  it('rejects with INVALID_RESPONSE when a 200 has no body', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => new Response(null, { status: 200 }));

    const error = await getPublicUser('x').catch((err: unknown) => err);

    expect(error).toMatchObject({
      kind: 'http',
      code: 'INVALID_RESPONSE',
      status: 200,
      retryable: false,
    });
  });

  it('without a stored session fails with INVALID_SESSION and does not call the API', async () => {
    jest.spyOn(tokenStorage, 'getTokens').mockResolvedValue(null);
    const fetchSpy = jest.spyOn(globalThis, 'fetch');

    const error = await getPublicUser('x').catch((err: unknown) => err);

    expect(error).toMatchObject({ code: 'INVALID_SESSION', retryable: false });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
