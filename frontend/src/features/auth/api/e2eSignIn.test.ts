import { api } from '../../../shared/api/client';
import { AppError } from '../../../shared/errors';
import { saveTokens } from '../tokenStorage';
import { signInForE2E } from './e2eSignIn';

jest.mock('../../../shared/api/client', () => ({ api: { POST: jest.fn() } }));
jest.mock('../tokenStorage', () => ({ saveTokens: jest.fn() }));

const post = jest.mocked(api.POST);
const saved = jest.mocked(saveTokens);

afterEach(() => {
  delete process.env.EXPO_PUBLIC_E2E_BUILD;
  jest.clearAllMocks();
});

it('refuses E2E login unless the build is explicitly enabled', async () => {
  await expect(signInForE2E()).rejects.toThrow();
  expect(post).not.toHaveBeenCalled();
  expect(saved).not.toHaveBeenCalled();
});

it('stores a real session returned by the test login endpoint', async () => {
  process.env.EXPO_PUBLIC_E2E_BUILD = 'true';
  post.mockResolvedValueOnce({
    data: { access_token: 'access', refresh_token: 'refresh' },
  } as never);
  await signInForE2E();
  expect(post).toHaveBeenCalledWith('/api/auth/test-login', { body: { role: 'user' } });
  expect(saved).toHaveBeenCalledWith({ accessToken: 'access', refreshToken: 'refresh' });
});

it('does not save a session when the response is missing', async () => {
  process.env.EXPO_PUBLIC_E2E_BUILD = 'true';
  post.mockResolvedValueOnce({} as never);
  await expect(signInForE2E()).rejects.toThrow();
  expect(saved).not.toHaveBeenCalled();
});

it('fails with an INVALID_RESPONSE AppError when the response has no data', async () => {
  process.env.EXPO_PUBLIC_E2E_BUILD = 'true';
  post.mockResolvedValueOnce({} as never);
  const error = await signInForE2E().catch((e: unknown) => e);
  expect(error).toBeInstanceOf(AppError);
  expect(error).toMatchObject({
    kind: 'http',
    code: 'INVALID_RESPONSE',
    status: 200,
    retryable: false,
  });
});

it('refuses to run without the E2E flag with a plain Error, not an AppError', async () => {
  const error = await signInForE2E().catch((e: unknown) => e);
  expect(error).toBeInstanceOf(Error);
  expect(error).not.toBeInstanceOf(AppError);
  expect((error as Error).message).toBe('E2E build required');
});
