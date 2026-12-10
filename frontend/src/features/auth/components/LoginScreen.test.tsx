import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo, Dimensions, Platform, StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { LOGOUT_NOTICE } from '../hooks/useLogout';
import * as googleAuthHook from '../hooks/useGoogleAuth';
import { HILL_REFLECTION_SHARE, HILL_SHARE, LAKE_SHARE } from '../../../shared/ui/lakeLayout';
import { LIMITS, PerseidShower, REDUCED_MOTION_COUNT, SLOT_COUNT } from './PerseidShower';
import { authErrorMessage, toAuthErrorMessage } from '../strings';
import i18n from '../../../shared/i18n';
import { AppError, networkError } from '../../../shared/errors';
import * as googleSignInModule from '../api/googleSignIn';
import * as currentUserModule from '../api/getCurrentUser';
import * as refreshTokenModule from '../api/refreshToken';
import * as tokenStorage from '../tokenStorage';
import * as offlineDb from '../../../shared/offline/db';
import * as e2eSignIn from '../api/e2eSignIn';
import LoginScreen from '../../../app/login';

// Texts of the sign-in UI in Catalan, the language of the tests (jest.setup.js), US #93.
const TEXT = {
  appName: 'Perseida',
  tagline: 'Mira cap amunt',
  continueWithGoogle: 'Continua amb Google',
  logoutNotConfirmed:
    "S'ha tancat la sessió en aquest dispositiu, però no s'ha pogut confirmar al servidor.",
} as const;

const mockReplace = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockParams,
  useRouter: () => ({ replace: mockReplace }),
}));

const mockSecureStore = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  setItemAsync: jest.fn(async (key: string, value: string) => {
    mockSecureStore.set(key, value);
  }),
  getItemAsync: jest.fn(async (key: string) => mockSecureStore.get(key) ?? null),
  deleteItemAsync: jest.fn(async (key: string) => {
    mockSecureStore.delete(key);
  }),
}));

const mockPromptAsync = jest.fn();
const mockExchangeCodeAsync = jest.fn();
jest.mock('expo-auth-session', () => ({
  AuthRequest: jest.fn().mockImplementation(() => ({
    promptAsync: mockPromptAsync,
    codeVerifier: 'mock-code-verifier-12345',
    state: 'mock-csrf-state-abcde',
  })),
  exchangeCodeAsync: jest.fn((...args: unknown[]) => mockExchangeCodeAsync(...args)),
  ResponseType: { Code: 'code' },
  CodeChallengeMethod: { S256: 'S256' },
  makeRedirectUri: jest.fn(() => 'perseida://oauth/callback'),
}));

const mockUseReducedMotion = jest.fn(() => false);
// Every meteor launch, with the (fake) clock at that moment and its flight time.
const mockLaunches: { start: number; duration: number }[] = [];
const mockWithTiming = jest.fn((value: number, config?: unknown) => {
  const { duration, easing } = config as { duration: number; easing: unknown };
  // The meteors fly with a linear easing; the lake loops (waves, bubbles...) use another one.
  if (easing === 'linear') mockLaunches.push({ start: Date.now(), duration });
  return value;
});

// Reanimated needs its native worklets runtime, which does not run under Jest: the stand-in in
// __mocks__ keeps the values (no animation); here only the two things the tests watch change.
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  ...jest.requireActual('../../../../__mocks__/react-native-reanimated'),
  useReducedMotion: () => mockUseReducedMotion(),
  withTiming: (value: number, config: unknown) => mockWithTiming(value, config),
}));

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

async function renderScreen() {
  return render(
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <LoginScreen />
    </SafeAreaProvider>,
  );
}

const originalWebClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;

afterEach(() => {
  jest.clearAllMocks();
  jest.restoreAllMocks();
  mockSecureStore.clear();
  mockPromptAsync.mockReset();
  mockExchangeCodeAsync.mockReset();
  mockLaunches.length = 0;
  mockUseReducedMotion.mockReturnValue(false);
  mockParams = {};
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = originalWebClientId;
  delete process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
  delete process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID;
});

describe('Login screen', () => {
  it('TG-536 reports a storage failure and keeps sign in usable', async () => {
    jest.spyOn(tokenStorage, 'getTokens').mockRejectedValueOnce(new Error('storage'));
    const signIn = jest.fn();
    jest
      .spyOn(googleAuthHook, 'useGoogleAuth')
      .mockReturnValue({ signIn, isAuthenticating: false });
    await renderScreen();
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(authErrorMessage('INTERNAL_ERROR')),
    );
    await fireEvent.press(screen.getByRole('button', { name: TEXT.continueWithGoogle }));
    expect(signIn).toHaveBeenCalled();
  });
  it('shows the app name as the screen heading and the tagline', async () => {
    await renderScreen();

    expect(screen.getByRole('header', { name: TEXT.appName })).toBeOnTheScreen();
    expect(screen.getByText(TEXT.tagline)).toBeOnTheScreen();
  });

  it('TG-43 Criteri 1: offers the Google button, reachable by role and name', async () => {
    await renderScreen();

    expect(screen.getByRole('button', { name: TEXT.continueWithGoogle })).toBeOnTheScreen();
  });

  it('shows no notice until the button is pressed', async () => {
    await renderScreen();

    expect(screen.queryByRole('alert')).not.toBeOnTheScreen();
  });

  it('TG-43 #233: redirects already authenticated users to /(app)', async () => {
    jest.spyOn(tokenStorage, 'getTokens').mockResolvedValueOnce({
      accessToken: 'existing-acc',
      refreshToken: 'existing-ref',
    });

    await renderScreen();

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/(app)'));
  });

  it('TG-43 Criteri 1: triggers Google OAuth PKCE flow when the button is pressed', async () => {
    const mockSignIn = jest.fn();
    jest.spyOn(googleAuthHook, 'useGoogleAuth').mockReturnValue({
      signIn: mockSignIn,
      isAuthenticating: false,
    });
    await renderScreen();

    await fireEvent.press(screen.getByRole('button', { name: TEXT.continueWithGoogle }));

    expect(mockSignIn).toHaveBeenCalled();
  });

  it('TG-43 Criteri 1: does not trigger sign in and exposes busy/disabled accessibility state when authentication is in progress (WCAG 4.1.2)', async () => {
    const mockSignIn = jest.fn();
    jest.spyOn(googleAuthHook, 'useGoogleAuth').mockReturnValue({
      signIn: mockSignIn,
      isAuthenticating: true,
    });
    await renderScreen();

    const button = screen.getByRole('button', { name: TEXT.continueWithGoogle });
    expect(button.props.accessibilityState).toEqual({ busy: true, disabled: true });

    await fireEvent.press(button);

    expect(mockSignIn).not.toHaveBeenCalled();
  });

  it('TG-43 Criteris 3, 4, 6: exchanges id_token for app session tokens, saves them, and navigates to the app', async () => {
    const mockTokens = {
      access_token: 'acc-1',
      refresh_token: 'ref-1',
      token_type: 'bearer' as const,
      expires_in: 900,
    };
    jest.spyOn(googleSignInModule, 'signInWithGoogle').mockResolvedValueOnce(mockTokens);
    const saveSpy = jest.spyOn(tokenStorage, 'saveTokens').mockResolvedValueOnce();

    let capturedOptions: googleAuthHook.UseGoogleAuthOptions | undefined;
    jest.spyOn(googleAuthHook, 'useGoogleAuth').mockImplementation((opts) => {
      capturedOptions = opts;
      return {
        signIn: jest.fn(async () => {
          await capturedOptions?.onSuccess?.('id-token-valid');
          return { type: 'success' as const, idToken: 'id-token-valid' };
        }),
        isAuthenticating: false,
      };
    });

    await renderScreen();

    await fireEvent.press(screen.getByRole('button', { name: TEXT.continueWithGoogle }));

    expect(googleSignInModule.signInWithGoogle).toHaveBeenCalledWith('id-token-valid');
    expect(saveSpy).toHaveBeenCalledWith({ accessToken: 'acc-1', refreshToken: 'ref-1' });
    expect(mockReplace).toHaveBeenCalledWith('/(app)');
  });

  it('TG-66 Criteri 7: wipes the offline data of whoever was before saving the new session', async () => {
    jest.spyOn(googleSignInModule, 'signInWithGoogle').mockResolvedValueOnce({
      access_token: 'acc-1',
      refresh_token: 'ref-1',
      token_type: 'bearer' as const,
      expires_in: 900,
    });
    const calls: string[] = [];
    jest.spyOn(offlineDb, 'wipeOfflineDb').mockImplementation(async () => void calls.push('wipe'));
    jest.spyOn(tokenStorage, 'saveTokens').mockImplementation(async () => void calls.push('save'));
    jest.spyOn(googleAuthHook, 'useGoogleAuth').mockImplementation((opts) => ({
      signIn: jest.fn(async () => {
        await opts?.onSuccess?.('id-token-valid');
        return { type: 'success' as const, idToken: 'id-token-valid' };
      }),
      isAuthenticating: false,
    }));

    await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: TEXT.continueWithGoogle }));

    await waitFor(() => expect(calls).toEqual(['wipe', 'save']));
  });

  describe('on the web, where the panel lives (TG-77 criteri 2)', () => {
    const signInOk = async () => {
      jest.spyOn(googleSignInModule, 'signInWithGoogle').mockResolvedValueOnce({
        access_token: 'acc-1',
        refresh_token: 'ref-1',
        token_type: 'bearer' as const,
        expires_in: 900,
      });
      jest.spyOn(tokenStorage, 'saveTokens').mockResolvedValueOnce();
      let capturedOptions: googleAuthHook.UseGoogleAuthOptions | undefined;
      jest.spyOn(googleAuthHook, 'useGoogleAuth').mockImplementation((opts) => {
        capturedOptions = opts;
        return {
          signIn: jest.fn(async () => {
            await capturedOptions?.onSuccess?.('id-token-valid');
            return { type: 'success' as const, idToken: 'id-token-valid' };
          }),
          isAuthenticating: false,
        };
      });
      await renderScreen();
      await fireEvent.press(screen.getByRole('button', { name: TEXT.continueWithGoogle }));
    };

    const existingSession = async () => {
      jest.spyOn(tokenStorage, 'getTokens').mockResolvedValueOnce({
        accessToken: 'existing-acc',
        refreshToken: 'existing-ref',
      });
      await renderScreen();
    };

    beforeEach(() => {
      jest.replaceProperty(Platform, 'OS', 'web');
    });

    it.each(['admin', 'moderator'] as const)(
      'takes a signed-in %s to the panel, not to the mobile app',
      async (role) => {
        jest.spyOn(currentUserModule, 'getCurrentUser').mockResolvedValue({ role } as never);

        await signInOk();

        expect(mockReplace).toHaveBeenCalledWith('/panel');
        expect(mockReplace).not.toHaveBeenCalledWith('/(app)');
      },
    );

    it('takes a signed-in plain user to the mobile app', async () => {
      jest.spyOn(currentUserModule, 'getCurrentUser').mockResolvedValue({ role: 'user' } as never);

      await signInOk();

      expect(mockReplace).toHaveBeenCalledWith('/(app)');
      expect(mockReplace).not.toHaveBeenCalledWith('/panel');
    });

    it('takes a person whose profile cannot be read to the mobile app', async () => {
      jest.spyOn(currentUserModule, 'getCurrentUser').mockRejectedValue(new Error('offline'));

      await signInOk();

      expect(mockReplace).toHaveBeenCalledWith('/(app)');
    });

    const expiredAccessToken = () =>
      new AppError({ kind: 'http', code: 'INVALID_SESSION', status: 401, retryable: false });

    it('renews the session and takes an admin with an expired access token to the panel', async () => {
      const profile = jest
        .spyOn(currentUserModule, 'getCurrentUser')
        .mockRejectedValueOnce(expiredAccessToken())
        .mockResolvedValueOnce({ role: 'admin' } as never);
      const refresh = jest
        .spyOn(refreshTokenModule, 'refreshSession')
        .mockResolvedValue({ access_token: 'acc-2' } as never);

      await existingSession();

      await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/panel'));
      expect(refresh).toHaveBeenCalledTimes(1);
      expect(profile).toHaveBeenCalledTimes(2);
      expect(mockReplace).not.toHaveBeenCalledWith('/(app)');
    });

    it('takes a person whose session cannot be renewed to the mobile app', async () => {
      jest.spyOn(currentUserModule, 'getCurrentUser').mockRejectedValue(expiredAccessToken());
      jest.spyOn(refreshTokenModule, 'refreshSession').mockResolvedValue(null);

      await existingSession();

      await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/(app)'));
      expect(mockReplace).not.toHaveBeenCalledWith('/panel');
    });

    it('does not renew the session when the profile is read at the first attempt', async () => {
      jest.spyOn(currentUserModule, 'getCurrentUser').mockResolvedValue({ role: 'admin' } as never);
      const refresh = jest.spyOn(refreshTokenModule, 'refreshSession');

      await existingSession();

      await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/panel'));
      expect(refresh).not.toHaveBeenCalled();
    });

    it('takes an admin who already has a session to the panel', async () => {
      jest.spyOn(currentUserModule, 'getCurrentUser').mockResolvedValue({ role: 'admin' } as never);

      await existingSession();

      await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/panel'));
      expect(mockReplace).not.toHaveBeenCalledWith('/(app)');
    });

    it('takes a plain user who already has a session to the mobile app', async () => {
      jest.spyOn(currentUserModule, 'getCurrentUser').mockResolvedValue({ role: 'user' } as never);

      await existingSession();

      await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/(app)'));
      expect(mockReplace).not.toHaveBeenCalledWith('/panel');
    });
  });

  it('TG-43 Criteri 5: handles cancellation from useGoogleAuth without error notice', async () => {
    let capturedOptions: googleAuthHook.UseGoogleAuthOptions | undefined;
    jest.spyOn(googleAuthHook, 'useGoogleAuth').mockImplementation((opts) => {
      capturedOptions = opts;
      return {
        signIn: jest.fn(async () => {
          capturedOptions?.onCancel?.();
          return { type: 'cancel' as const };
        }),
        isAuthenticating: false,
      };
    });
    await renderScreen();

    await fireEvent.press(screen.getByRole('button', { name: TEXT.continueWithGoogle }));

    expect(screen.queryByRole('alert')).not.toBeOnTheScreen();
    expect(screen.getByRole('button', { name: TEXT.continueWithGoogle })).toBeOnTheScreen();
  });

  it('TG-43 Criteri 5: displays and announces error notice when authentication encounters a network error', async () => {
    let capturedOptions: googleAuthHook.UseGoogleAuthOptions | undefined;
    jest.spyOn(googleAuthHook, 'useGoogleAuth').mockImplementation((opts) => {
      capturedOptions = opts;
      return {
        signIn: jest.fn(async () => {
          capturedOptions?.onError?.(networkError());
          return { type: 'error' as const, error: networkError() };
        }),
        isAuthenticating: false,
      };
    });
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    await renderScreen();

    await fireEvent.press(screen.getByRole('button', { name: TEXT.continueWithGoogle }));

    const expectedText = authErrorMessage('NETWORK_ERROR');
    expect(screen.getByText(expectedText)).toBeOnTheScreen();
    expect(announce).toHaveBeenCalledWith(expectedText);
  });

  it('TG-43 Criteri 5: displays translated toast for 401 INVALID_GOOGLE_TOKEN', async () => {
    let capturedOptions: googleAuthHook.UseGoogleAuthOptions | undefined;
    jest.spyOn(googleAuthHook, 'useGoogleAuth').mockImplementation((opts) => {
      capturedOptions = opts;
      return {
        signIn: jest.fn(async () => {
          const err = new AppError({
            kind: 'http',
            status: 401,
            code: 'INVALID_GOOGLE_TOKEN',
            retryable: true,
          });
          capturedOptions?.onError?.(err);
          return { type: 'error' as const, error: err };
        }),
        isAuthenticating: false,
      };
    });
    await renderScreen();

    await fireEvent.press(screen.getByRole('button', { name: TEXT.continueWithGoogle }));

    expect(screen.getByText(authErrorMessage('INVALID_GOOGLE_TOKEN'))).toBeOnTheScreen();
  });

  it('TG-43 Criteri 5: displays translated toast for 403 ACCOUNT_SUSPENDED', async () => {
    let capturedOptions: googleAuthHook.UseGoogleAuthOptions | undefined;
    jest.spyOn(googleAuthHook, 'useGoogleAuth').mockImplementation((opts) => {
      capturedOptions = opts;
      return {
        signIn: jest.fn(async () => {
          const err = new AppError({
            kind: 'http',
            status: 403,
            code: 'ACCOUNT_SUSPENDED',
            retryable: false,
          });
          capturedOptions?.onError?.(err);
          return { type: 'error' as const, error: err };
        }),
        isAuthenticating: false,
      };
    });
    await renderScreen();

    await fireEvent.press(screen.getByRole('button', { name: TEXT.continueWithGoogle }));
    expect(screen.getByText(authErrorMessage('ACCOUNT_SUSPENDED'))).toBeOnTheScreen();
  });

  it('TG-43 Criteri 5: displays translated toast for 403 ACCOUNT_DELETED', async () => {
    let capturedOptions: googleAuthHook.UseGoogleAuthOptions | undefined;
    jest.spyOn(googleAuthHook, 'useGoogleAuth').mockImplementation((opts) => {
      capturedOptions = opts;
      return {
        signIn: jest.fn(async () => {
          const err = new AppError({
            kind: 'http',
            status: 403,
            code: 'ACCOUNT_DELETED',
            retryable: false,
          });
          capturedOptions?.onError?.(err);
          return { type: 'error' as const, error: err };
        }),
        isAuthenticating: false,
      };
    });
    await renderScreen();

    await fireEvent.press(screen.getByRole('button', { name: TEXT.continueWithGoogle }));
    expect(screen.getByText(authErrorMessage('ACCOUNT_DELETED'))).toBeOnTheScreen();
  });

  it('TG-43 Criteri 5: displays translated toast for 409 EMAIL_ALREADY_REGISTERED', async () => {
    let capturedOptions: googleAuthHook.UseGoogleAuthOptions | undefined;
    jest.spyOn(googleAuthHook, 'useGoogleAuth').mockImplementation((opts) => {
      capturedOptions = opts;
      return {
        signIn: jest.fn(async () => {
          const err = new AppError({
            kind: 'http',
            status: 409,
            code: 'EMAIL_ALREADY_REGISTERED',
            retryable: false,
          });
          capturedOptions?.onError?.(err);
          return { type: 'error' as const, error: err };
        }),
        isAuthenticating: false,
      };
    });
    await renderScreen();

    await fireEvent.press(screen.getByRole('button', { name: TEXT.continueWithGoogle }));

    expect(screen.getByText(authErrorMessage('EMAIL_ALREADY_REGISTERED'))).toBeOnTheScreen();
  });

  it('TG-43 Criteri 5: displays translated toast for 503 IDENTITY_PROVIDER_UNAVAILABLE', async () => {
    let capturedOptions: googleAuthHook.UseGoogleAuthOptions | undefined;
    jest.spyOn(googleAuthHook, 'useGoogleAuth').mockImplementation((opts) => {
      capturedOptions = opts;
      return {
        signIn: jest.fn(async () => {
          const err = new AppError({
            kind: 'http',
            status: 503,
            code: 'IDENTITY_PROVIDER_UNAVAILABLE',
            retryable: true,
          });
          capturedOptions?.onError?.(err);
          return { type: 'error' as const, error: err };
        }),
        isAuthenticating: false,
      };
    });
    await renderScreen();

    await fireEvent.press(screen.getByRole('button', { name: TEXT.continueWithGoogle }));

    expect(screen.getByText(authErrorMessage('IDENTITY_PROVIDER_UNAVAILABLE'))).toBeOnTheScreen();
  });

  it('explains that the sign-out was not confirmed when it comes from a failed logout', async () => {
    mockParams = { notice: LOGOUT_NOTICE };

    await renderScreen();

    expect(screen.getByText(TEXT.logoutNotConfirmed)).toBeOnTheScreen();
  });

  it.each(['ACCOUNT_SUSPENDED', 'ACCOUNT_DELETED'])(
    'TG-656: shows the translated %s message when it comes from the chat',
    async (code) => {
      mockParams = { notice: code };

      await renderScreen();

      expect(screen.getByText(authErrorMessage(code))).toBeOnTheScreen();
      expect(screen.queryByText(TEXT.logoutNotConfirmed)).not.toBeOnTheScreen();
    },
  );

  it('TG-849: shows the translated error when Google sends the person back with one', async () => {
    mockParams = { notice: 'INVALID_GOOGLE_TOKEN' };

    await renderScreen();

    expect(screen.getByText(authErrorMessage('INVALID_GOOGLE_TOKEN'))).toBeOnTheScreen();
  });

  it('shows no notice for an unknown notice param', async () => {
    mockParams = { notice: 'something-else' };

    await renderScreen();

    expect(screen.queryByText(TEXT.logoutNotConfirmed)).not.toBeOnTheScreen();
  });

  it('leaves the announcement to the live region on Android', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    let capturedOptions: googleAuthHook.UseGoogleAuthOptions | undefined;
    jest.spyOn(googleAuthHook, 'useGoogleAuth').mockImplementation((opts) => {
      capturedOptions = opts;
      return {
        signIn: jest.fn(async () => {
          capturedOptions?.onError?.(networkError());
          return { type: 'error' as const, error: networkError() };
        }),
        isAuthenticating: false,
      };
    });
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    await renderScreen();

    await fireEvent.press(screen.getByRole('button', { name: TEXT.continueWithGoogle }));

    const expectedText = authErrorMessage('NETWORK_ERROR');
    expect(screen.getByText(expectedText)).toBeOnTheScreen();
    expect(announce).not.toHaveBeenCalled();
  });

  describe("TG-43 Criteri 8: Proves del flux d'inici de sessió amb mocks natius (expo-auth-session, fetch, expo-secure-store)", () => {
    beforeEach(() => {
      process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = 'test-google-web-client-id';
      process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID = 'test-google-ios-client-id';
      process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID = 'test-google-android-client-id';
    });

    it('TG-536 reports a rejected OAuth prompt and re-enables sign in', async () => {
      mockPromptAsync.mockRejectedValueOnce(new Error('prompt failed'));
      await renderScreen();
      await act(async () => {
        await fireEvent.press(screen.getByRole('button', { name: TEXT.continueWithGoogle }));
      });
      expect(screen.getByRole('alert')).toHaveTextContent(authErrorMessage('INTERNAL_ERROR'));
      expect(screen.getByRole('button', { name: TEXT.continueWithGoogle })).not.toBeDisabled();
    });

    it('completes the full authentication flow end-to-end, persists tokens, and redirects (TG-43 Criteris 1, 2, 3, 4, 6, 8)', async () => {
      mockPromptAsync.mockResolvedValueOnce({
        type: 'success',
        params: { code: 'auth-code-test-123', state: 'mock-csrf-state-abcde' },
      });
      mockExchangeCodeAsync.mockResolvedValueOnce({
        idToken: 'google-id-token-xyz',
      });
      const fetchSpy = jest.spyOn(globalThis, 'fetch').mockImplementation(
        async () =>
          new Response(
            JSON.stringify({
              access_token: 'native-acc-token',
              refresh_token: 'native-ref-token',
              token_type: 'bearer',
              expires_in: 900,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
      );

      await renderScreen();

      await act(async () => {
        await fireEvent.press(screen.getByRole('button', { name: TEXT.continueWithGoogle }));
      });

      // 1. AuthRequest launched with PKCE
      expect(mockPromptAsync).toHaveBeenCalled();
      // 2. Exchange code directly with Google without client_secret
      expect(mockExchangeCodeAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          code: 'auth-code-test-123',
          extraParams: expect.objectContaining({
            code_verifier: 'mock-code-verifier-12345',
          }),
        }),
        expect.anything(),
      );
      // 3. POST /api/auth/google called with id_token and device language
      expect(fetchSpy).toHaveBeenCalled();
      const request = fetchSpy.mock.calls[0][0] as Request;
      expect(request.method).toBe('POST');
      expect(request.url).toBe('http://api.test/api/auth/google');
      const body = await request.json();
      expect(body).toEqual({
        id_token: 'google-id-token-xyz',
        language: expect.stringMatching(/^(ca|es|en)$/),
      });
      // 4. Tokens stored securely in SecureStore
      expect(mockSecureStore.get('perseida.accessToken')).toBe('native-acc-token');
      expect(mockSecureStore.get('perseida.refreshToken')).toBe('native-ref-token');
      // 5. User redirected to app
      expect(mockReplace).toHaveBeenCalledWith('/(app)');
    });

    it('handles user cancellation without throwing or displaying errors (TG-43 Criteri 5, 8)', async () => {
      mockPromptAsync.mockResolvedValueOnce({ type: 'cancel' });
      const fetchSpy = jest.spyOn(globalThis, 'fetch');

      await renderScreen();

      await act(async () => {
        await fireEvent.press(screen.getByRole('button', { name: TEXT.continueWithGoogle }));
      });

      expect(mockPromptAsync).toHaveBeenCalled();
      expect(mockExchangeCodeAsync).not.toHaveBeenCalled();
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(mockReplace).not.toHaveBeenCalled();
      expect(screen.queryByRole('alert')).not.toBeOnTheScreen();
      expect(screen.getByRole('button', { name: TEXT.continueWithGoogle })).toBeOnTheScreen();
    });

    it('handles backend 401 INVALID_GOOGLE_TOKEN and shows translated alert (TG-43 Criteri 5, 8)', async () => {
      mockPromptAsync.mockResolvedValueOnce({
        type: 'success',
        params: { code: 'auth-code-test-123', state: 'mock-csrf-state-abcde' },
      });
      mockExchangeCodeAsync.mockResolvedValueOnce({
        idToken: 'bad-google-id-token',
      });
      jest.spyOn(globalThis, 'fetch').mockImplementation(
        async () =>
          new Response(
            JSON.stringify({
              type: 'urn:perseida:error:INVALID_GOOGLE_TOKEN',
              status: 401,
              code: 'INVALID_GOOGLE_TOKEN',
              title: 'Unauthorized',
              detail: 'Invalid token',
            }),
            { status: 401, headers: { 'Content-Type': 'application/problem+json' } },
          ),
      );

      await renderScreen();

      await act(async () => {
        await fireEvent.press(screen.getByRole('button', { name: TEXT.continueWithGoogle }));
      });

      expect(screen.getByText(authErrorMessage('INVALID_GOOGLE_TOKEN'))).toBeOnTheScreen();
      expect(mockReplace).not.toHaveBeenCalled();
      expect(mockSecureStore.get('perseida.accessToken')).toBeUndefined();
    });

    it('handles backend 403 ACCOUNT_SUSPENDED and shows translated alert (TG-43 Criteri 5, 8)', async () => {
      mockPromptAsync.mockResolvedValueOnce({
        type: 'success',
        params: { code: 'auth-code-test-123', state: 'mock-csrf-state-abcde' },
      });
      mockExchangeCodeAsync.mockResolvedValueOnce({
        idToken: 'suspended-google-id-token',
      });
      jest.spyOn(globalThis, 'fetch').mockImplementation(
        async () =>
          new Response(
            JSON.stringify({
              type: 'urn:perseida:error:ACCOUNT_SUSPENDED',
              status: 403,
              code: 'ACCOUNT_SUSPENDED',
              title: 'Forbidden',
              detail: 'Account suspended',
            }),
            { status: 403, headers: { 'Content-Type': 'application/problem+json' } },
          ),
      );

      await renderScreen();

      await act(async () => {
        await fireEvent.press(screen.getByRole('button', { name: TEXT.continueWithGoogle }));
      });

      expect(screen.getByText(authErrorMessage('ACCOUNT_SUSPENDED'))).toBeOnTheScreen();
      expect(mockReplace).not.toHaveBeenCalled();
    });

    it('handles backend 503 IDENTITY_PROVIDER_UNAVAILABLE and shows translated alert (TG-43 Criteri 5, 8)', async () => {
      mockPromptAsync.mockResolvedValueOnce({
        type: 'success',
        params: { code: 'auth-code-test-123', state: 'mock-csrf-state-abcde' },
      });
      mockExchangeCodeAsync.mockResolvedValueOnce({
        idToken: 'google-id-token',
      });
      jest.spyOn(globalThis, 'fetch').mockImplementation(
        async () =>
          new Response(
            JSON.stringify({
              type: 'urn:perseida:error:IDENTITY_PROVIDER_UNAVAILABLE',
              status: 503,
              code: 'IDENTITY_PROVIDER_UNAVAILABLE',
              title: 'Service Unavailable',
              detail: 'Google identity provider down',
            }),
            { status: 503, headers: { 'Content-Type': 'application/problem+json' } },
          ),
      );

      await renderScreen();

      await act(async () => {
        await fireEvent.press(screen.getByRole('button', { name: TEXT.continueWithGoogle }));
      });

      expect(screen.getByText(authErrorMessage('IDENTITY_PROVIDER_UNAVAILABLE'))).toBeOnTheScreen();
      expect(mockReplace).not.toHaveBeenCalled();
    });

    it('handles network failure and displays network error toast (TG-43 Criteri 5, 8)', async () => {
      mockPromptAsync.mockResolvedValueOnce({
        type: 'success',
        params: { code: 'auth-code-test-123', state: 'mock-csrf-state-abcde' },
      });
      mockExchangeCodeAsync.mockResolvedValueOnce({
        idToken: 'google-id-token',
      });
      jest.spyOn(globalThis, 'fetch').mockImplementation(async () => {
        throw new TypeError('Network request failed');
      });

      await renderScreen();

      await act(async () => {
        await fireEvent.press(screen.getByRole('button', { name: TEXT.continueWithGoogle }));
      });

      expect(screen.getByText(authErrorMessage('NETWORK_ERROR'))).toBeOnTheScreen();
      expect(mockReplace).not.toHaveBeenCalled();
    });
  });

  it('hides the decorative Perseid shower from screen readers and from touches', async () => {
    await render(<PerseidShower />);

    const root = screen.toJSON() as { props: Record<string, unknown> };
    expect(root.props.accessibilityElementsHidden).toBe(true);
    expect(root.props.importantForAccessibility).toBe('no-hide-descendants');
    expect(root.props.pointerEvents).toBe('none');
  });

  describe('with the clock under control', () => {
    beforeEach(() => {
      jest.useFakeTimers();
      // The shower is random: a fixed seed keeps these tests from ever flaking (mulberry32).
      let state = 20261021;
      jest.spyOn(Math, 'random').mockImplementation(() => {
        state = (state + 0x6d2b79f5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      });
    });
    afterEach(() => jest.useRealTimers());

    const advance = (ms: number) =>
      act(async () => {
        await jest.advanceTimersByTimeAsync(ms);
      });

    it('launches meteors by itself, one after another, as time goes by', async () => {
      await renderScreen();
      expect(mockLaunches).toHaveLength(0);

      await advance(60_000);

      expect(mockLaunches.length).toBeGreaterThan(SLOT_COUNT);
    });

    it('gives every meteor its own flight time, inside the limits', async () => {
      await renderScreen();

      await advance(120_000);

      const durations = mockLaunches.map(({ duration }) => duration);
      expect(durations.length).toBeGreaterThan(20);
      durations.forEach((duration) => {
        expect(duration).toBeGreaterThanOrEqual(LIMITS.flightMs[0]);
        expect(duration).toBeLessThanOrEqual(LIMITS.flightMs[1]);
      });
      expect(new Set(durations.map((d) => Math.round(d))).size).toBeGreaterThan(
        durations.length * 0.8,
      );
    });

    it('keeps launching without ever stacking more flights than the limit', async () => {
      await renderScreen();

      await advance(180_000);

      expect(mockLaunches.length).toBeGreaterThan(20);
      // Sweep over the launches and landings, in time order, counting the flights in the air.
      const events = mockLaunches
        .flatMap(({ start, duration }) => [
          { at: start, change: 1 },
          { at: start + duration, change: -1 },
        ])
        // At the same instant a landing comes first: the place is free for the next launch.
        .sort((a, b) => a.at - b.at || a.change - b.change);
      let inFlight = 0;
      let mostAtOnce = 0;
      events.forEach(({ change }) => {
        inFlight += change;
        mostAtOnce = Math.max(mostAtOnce, inFlight);
      });
      expect(mostAtOnce).toBeLessThanOrEqual(LIMITS.maxActive[1]);
      expect(mostAtOnce).toBeGreaterThanOrEqual(2);
    });
  });

  describe('reflection layers', () => {
    type StyleNode = { props?: { style?: unknown }; children?: (StyleNode | string)[] | null };
    const reflectionLayers = () => {
      const layers: Record<string, unknown>[] = [];
      const walk = (node: StyleNode | string) => {
        if (typeof node === 'string') return;
        const style = StyleSheet.flatten(node.props?.style as never) as Record<string, unknown>;
        if (style?.overflow === 'hidden' && typeof style.top === 'number' && style.bottom === 0) {
          layers.push(style);
        }
        node.children?.forEach(walk);
      };
      walk(screen.toJSON() as unknown as StyleNode);
      return layers;
    };
    const { height } = Dimensions.get('window');
    // Below the waterline and below the upside-down hills the water shows: only sky is
    // reflected under that line.
    const expectedTop = height * (1 - LAKE_SHARE) + height * HILL_SHARE * HILL_REFLECTION_SHARE;

    it('keeps every reflection in a layer that is only water, never in the air', async () => {
      await renderScreen();

      const layers = reflectionLayers();

      expect(layers).toHaveLength(SLOT_COUNT);
      layers.forEach((layer) => expect(layer.top).toBeCloseTo(expectedTop, 5));
    });

    it('measures the layer itself, so a phone whose screen is shorter than its window still lines up', async () => {
      await renderScreen();
      const { width } = Dimensions.get('window');

      await fireEvent(
        screen.getByTestId('perseid-shower', { includeHiddenElements: true }),
        'layout',
        {
          nativeEvent: { layout: { x: 0, y: 0, width, height: height - 48 } },
        },
      );

      // The water is anchored to the bottom: the waterline moves up with the bottom edge.
      reflectionLayers().forEach((layer) => expect(layer.top).toBeCloseTo(expectedTop - 48, 5));
    });
  });

  describe('each reflection is the exact mirror image of its meteor', () => {
    type Transform = { translateX?: number; translateY?: number; rotate?: string; scaleX?: number };
    type Bar = {
      left: number;
      top: number;
      width: number;
      height: number;
      opacity: number;
      transform: Transform[];
    };
    type TreeNode = { props?: { style?: unknown }; children?: (TreeNode | string)[] | null };

    /** [sky bar, reflection bar] of every meteor, with the top of the layer that holds each. */
    const meteorPairs = () => {
      const layers: { top: number; isReflection: boolean; bar: Bar }[] = [];
      const walk = (node: TreeNode | string) => {
        if (typeof node === 'string') return;
        const style = StyleSheet.flatten(node.props?.style as never) as Record<string, unknown>;
        if (style?.overflow === 'hidden' && typeof style.top === 'number') {
          const child = node.children?.[0];
          if (child && typeof child !== 'string') {
            layers.push({
              top: style.top,
              isReflection: style.bottom === 0,
              bar: StyleSheet.flatten(child.props?.style as never) as unknown as Bar,
            });
          }
        }
        node.children?.forEach(walk);
      };
      walk(screen.toJSON() as unknown as TreeNode);
      const sky = layers.filter((layer) => !layer.isReflection);
      const reflections = layers.filter((layer) => layer.isReflection);
      return sky.map((layer, index) => ({ sky: layer, reflection: reflections[index] }));
    };

    /** Where the head (left end) and the end of the tail of a bar are on the screen. */
    const ends = ({ top, bar }: { top: number; bar: Bar }) => {
      const find = (key: keyof Transform) => bar.transform.find((t) => key in t)?.[key];
      const rotation = (parseFloat(String(find('rotate'))) * Math.PI) / 180;
      const head = {
        x: bar.left + Number(find('translateX')),
        y: top + bar.top + bar.height / 2 + Number(find('translateY')),
      };
      const length = bar.width * Number(find('scaleX'));
      return {
        head,
        tail: { x: head.x + length * Math.cos(rotation), y: head.y + length * Math.sin(rotation) },
      };
    };

    beforeEach(() => {
      // Reduced motion freezes every meteor halfway through its flight: a fixed picture
      // that is built by the very same code as the moving one.
      mockUseReducedMotion.mockReturnValue(true);
      let state = 4242;
      jest.spyOn(Math, 'random').mockImplementation(() => {
        state = (state + 0x6d2b79f5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      });
    });

    const waterline = Dimensions.get('window').height * (1 - LAKE_SHARE);

    it('is under it (same x) and mirrored across the waterline, head and tail', async () => {
      await renderScreen();

      const pairs = meteorPairs();
      expect(pairs).toHaveLength(REDUCED_MOTION_COUNT);
      pairs.forEach(({ sky, reflection }) => {
        const real = ends(sky);
        const mirror = ends(reflection);

        expect(mirror.head.x).toBeCloseTo(real.head.x, 6);
        expect(mirror.tail.x).toBeCloseTo(real.tail.x, 6);
        // As far below the waterline as the real one is above it.
        expect(mirror.head.y - waterline).toBeCloseTo(waterline - real.head.y, 6);
        expect(mirror.tail.y - waterline).toBeCloseTo(waterline - real.tail.y, 6);
      });
    });

    it('is as long as the meteor and as visible as it can be (a bit fainter, never brighter)', async () => {
      await renderScreen();

      meteorPairs().forEach(({ sky, reflection }) => {
        const real = ends(sky);
        const mirror = ends(reflection);

        expect(
          Math.hypot(mirror.tail.x - mirror.head.x, mirror.tail.y - mirror.head.y),
        ).toBeCloseTo(Math.hypot(real.tail.x - real.head.x, real.tail.y - real.head.y), 6);
        expect(reflection.bar.opacity).toBeGreaterThan(0);
        expect(reflection.bar.opacity).toBeLessThanOrEqual(sky.bar.opacity);
      });
    });

    it('falls with it: it is lower at the same instant than the meteor is high, never in the air', async () => {
      await renderScreen();

      meteorPairs().forEach(({ reflection }) => {
        const mirror = ends(reflection);

        // Both ends of the reflection are below the waterline.
        expect(mirror.head.y).toBeGreaterThanOrEqual(waterline);
        expect(mirror.tail.y).toBeGreaterThanOrEqual(waterline);
      });
    });
  });

  it('paints the shower before the content: no meteor can cover a letter or a button', async () => {
    await renderScreen();

    type Node = { props?: Record<string, unknown>; children?: (Node | string)[] | null };
    const order: Node[] = [];
    const walk = (node: Node | string) => {
      if (typeof node === 'string') return;
      order.push(node);
      node.children?.forEach(walk);
    };
    walk(screen.toJSON() as unknown as Node);
    const position = (matches: (node: Node) => boolean) => order.findIndex(matches);
    const shower = position(
      (node) =>
        node.props?.accessibilityElementsHidden === true && node.props?.pointerEvents === 'none',
    );
    const title = position((node) => node.props?.accessibilityRole === 'header');
    const button = position((node) => node.props?.accessibilityRole === 'button');

    expect(shower).toBeGreaterThanOrEqual(0);
    // Later in the tree is painted on top: the shower has to come first.
    expect(shower).toBeLessThan(title);
    expect(shower).toBeLessThan(button);
  });

  it('starts no animation with reduced motion on: the streaks stay frozen', async () => {
    mockUseReducedMotion.mockReturnValue(true);

    await renderScreen();

    expect(mockLaunches).toHaveLength(0);
    expect(mockWithTiming).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: TEXT.continueWithGoogle })).toBeOnTheScreen();
  });
});

describe('Login screen in the language of the app (US #93)', () => {
  afterEach(async () => {
    await act(async () => {
      await i18n.changeLanguage('ca');
    });
  });

  it('TG-93 c1 c6 shows the sign-in texts in the language of the app and follows a change', async () => {
    await renderScreen();

    await act(async () => {
      await i18n.changeLanguage('es');
    });
    expect(screen.getByRole('button', { name: 'Continúa con Google' })).toBeOnTheScreen();
    expect(screen.getByText('Mira hacia arriba')).toBeOnTheScreen();

    await act(async () => {
      await i18n.changeLanguage('en');
    });
    expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeOnTheScreen();
    expect(screen.getByText('Look up')).toBeOnTheScreen();
    // c3: the name of the app is not translated.
    expect(screen.getByRole('header', { name: 'Perseida' })).toBeOnTheScreen();
  });

  it('TG-93 c2 explains the unconfirmed sign-out in the language of the app', async () => {
    mockParams = { notice: LOGOUT_NOTICE };
    await act(async () => {
      await i18n.changeLanguage('en');
    });

    await renderScreen();

    expect(
      screen.getByText(
        'You have been signed out on this device, but the server could not confirm it.',
      ),
    ).toBeOnTheScreen();
  });
});

describe('E2E build login', () => {
  afterEach(() => {
    delete process.env.EXPO_PUBLIC_E2E_BUILD;
  });

  it('does not expose test login in an ordinary Android build', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    await renderScreen();
    expect(screen.queryByTestId('e2e-login')).toBeNull();
  });

  it('does not expose test login on the web even when the flag is set', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    process.env.EXPO_PUBLIC_E2E_BUILD = 'true';
    await renderScreen();
    expect(screen.queryByTestId('e2e-login')).toBeNull();
  });

  it('signs in and opens the app in an explicitly enabled Android build', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    process.env.EXPO_PUBLIC_E2E_BUILD = 'true';
    const signIn = jest.spyOn(e2eSignIn, 'signInForE2E').mockResolvedValue();
    await renderScreen();
    await fireEvent.press(screen.getByTestId('e2e-login'));
    await waitFor(() => expect(signIn).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/(app)'));
  });

  it('TG-361 labels the test login button and does not start busy', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    process.env.EXPO_PUBLIC_E2E_BUILD = 'true';
    await renderScreen();
    const button = screen.getByTestId('e2e-login');
    expect(screen.getByText(i18n.t('auth.testLogin'))).toBeOnTheScreen();
    expect(screen.getByText('Inicia la sessió de prova')).toBeOnTheScreen();
    expect(button.props.accessibilityState).toEqual(expect.objectContaining({ busy: false }));
  });

  it('TG-361 keeps the test login busy while it signs in and frees it afterwards', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    process.env.EXPO_PUBLIC_E2E_BUILD = 'true';
    let finish: () => void = () => undefined;
    jest.spyOn(e2eSignIn, 'signInForE2E').mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    await renderScreen();
    await fireEvent.press(screen.getByTestId('e2e-login'));
    expect(screen.getByTestId('e2e-login').props.accessibilityState.busy).toBe(true);
    expect(mockReplace).not.toHaveBeenCalled();
    await act(async () => finish());
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/(app)'));
    expect(screen.getByTestId('e2e-login').props.accessibilityState.busy).toBe(false);
  });

  it('TG-361 shows the error and frees the button when the test login fails', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    process.env.EXPO_PUBLIC_E2E_BUILD = 'true';
    jest.spyOn(e2eSignIn, 'signInForE2E').mockRejectedValue(networkError());
    await renderScreen();
    await fireEvent.press(screen.getByTestId('e2e-login'));
    expect(await screen.findByText(toAuthErrorMessage(networkError()))).toBeOnTheScreen();
    expect(screen.getByTestId('e2e-login').props.accessibilityState.busy).toBe(false);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('TG-361 shows the generic error when the test login fails with an unknown error', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    process.env.EXPO_PUBLIC_E2E_BUILD = 'true';
    jest.spyOn(e2eSignIn, 'signInForE2E').mockRejectedValue(new Error('boom'));
    await renderScreen();
    await fireEvent.press(screen.getByTestId('e2e-login'));
    expect(await screen.findByText(authErrorMessage('INTERNAL_ERROR', true))).toBeOnTheScreen();
    expect(screen.getByTestId('e2e-login').props.accessibilityState.busy).toBe(false);
  });
});
