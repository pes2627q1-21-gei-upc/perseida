import { render, waitFor } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AppError } from '../../../shared/errors';
import * as currentUserModule from '../api/getCurrentUser';
import * as googleSignInModule from '../api/googleSignIn';
import * as googleAuthModule from '../googleAuth';
import * as sessionModule from '../session';
import * as tokenStorage from '../tokenStorage';
import OAuthCallbackScreen from '../../../app/oauth/callback';

// TG-849: on the web Google comes back to /oauth/callback in the same tab (a full-page redirect,
// not a popup: COOP same-origin cuts a popup off its opener and SQLite needs that COOP).

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace }),
}));

jest.mock('expo-secure-store', () => ({
  setItemAsync: jest.fn(),
  getItemAsync: jest.fn(async () => null),
  deleteItemAsync: jest.fn(),
}));

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

const browser = globalThis as unknown as { location?: { hash: string } };
const HASH = '#id_token=header.payload.sig&state=s';
const TOKENS = { access_token: 'access-1', refresh_token: 'refresh-1' };

function renderScreen() {
  return render(
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <OAuthCallbackScreen />
    </SafeAreaProvider>,
  );
}

beforeEach(() => {
  browser.location = { hash: HASH };
});

afterEach(() => {
  delete browser.location;
  jest.restoreAllMocks();
  mockReplace.mockReset();
});

describe('OAuth callback (web)', () => {
  it('signs in with the id_token of the answer and goes to the panel for staff', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    const complete = jest
      .spyOn(googleAuthModule, 'completeGoogleWebRedirect')
      .mockReturnValue({ type: 'success', idToken: 'id-token-1' });
    const signIn = jest
      .spyOn(googleSignInModule, 'signInWithGoogle')
      .mockResolvedValue(TOKENS as Awaited<ReturnType<typeof googleSignInModule.signInWithGoogle>>);
    const prepare = jest.spyOn(sessionModule, 'prepareOfflineForSignIn').mockResolvedValue();
    const save = jest.spyOn(tokenStorage, 'saveTokens').mockResolvedValue();
    jest
      .spyOn(currentUserModule, 'getCurrentUser')
      .mockResolvedValue({ role: 'admin' } as Awaited<
        ReturnType<typeof currentUserModule.getCurrentUser>
      >);

    await renderScreen();

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/panel'));
    expect(complete).toHaveBeenCalledWith(HASH);
    expect(signIn).toHaveBeenCalledWith('id-token-1');
    expect(prepare).toHaveBeenCalledWith('access-1');
    expect(save).toHaveBeenCalledWith({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  });

  it('goes back to the sign-in screen without a notice when the person cancels', async () => {
    jest.spyOn(googleAuthModule, 'completeGoogleWebRedirect').mockReturnValue({ type: 'cancel' });
    const signIn = jest.spyOn(googleSignInModule, 'signInWithGoogle');

    await renderScreen();

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/login'));
    expect(signIn).not.toHaveBeenCalled();
  });

  it('goes back to the sign-in screen with the error code when the answer is not valid', async () => {
    jest.spyOn(googleAuthModule, 'completeGoogleWebRedirect').mockReturnValue({
      type: 'error',
      error: new AppError({
        kind: 'http',
        code: 'INVALID_GOOGLE_TOKEN',
        status: 401,
        retryable: false,
      }),
    });

    await renderScreen();

    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith({
        pathname: '/login',
        params: { notice: 'INVALID_GOOGLE_TOKEN' },
      }),
    );
  });

  it('goes back to the sign-in screen with the error code when the backend refuses the sign-in', async () => {
    jest
      .spyOn(googleAuthModule, 'completeGoogleWebRedirect')
      .mockReturnValue({ type: 'success', idToken: 'id-token-1' });
    jest
      .spyOn(googleSignInModule, 'signInWithGoogle')
      .mockRejectedValue(
        new AppError({ kind: 'http', code: 'ACCOUNT_SUSPENDED', status: 403, retryable: false }),
      );
    const save = jest.spyOn(tokenStorage, 'saveTokens');

    await renderScreen();

    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith({
        pathname: '/login',
        params: { notice: 'ACCOUNT_SUSPENDED' },
      }),
    );
    expect(save).not.toHaveBeenCalled();
  });
});
