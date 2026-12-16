import { api } from '../../../shared/api/client';
import { AppError } from '../../../shared/errors';
import { saveTokens } from '../tokenStorage';

// The server deliberately omits this test-only endpoint from the public OpenAPI schema.
type TestLoginClient = {
  POST: (
    path: '/api/auth/test-login',
    options: { body: { role: 'user' } },
  ) => Promise<{ data?: { access_token: string; refresh_token: string } }>;
};

export async function signInForE2E(): Promise<void> {
  if (process.env.EXPO_PUBLIC_E2E_BUILD !== 'true') throw new Error('E2E build required');
  const { data } = await (api as unknown as TestLoginClient).POST('/api/auth/test-login', {
    body: { role: 'user' },
  });
  if (!data) {
    throw new AppError({ kind: 'http', code: 'INVALID_RESPONSE', status: 200, retryable: false });
  }
  await saveTokens({ accessToken: data.access_token, refreshToken: data.refresh_token });
}
