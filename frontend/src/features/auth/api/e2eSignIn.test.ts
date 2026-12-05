import { api } from '../../../shared/api/client';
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
