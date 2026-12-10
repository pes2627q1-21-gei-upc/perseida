import {
  AuthRequest,
  exchangeCodeAsync,
  ResponseType,
  CodeChallengeMethod,
} from 'expo-auth-session';
import Constants from 'expo-constants';
import { Platform } from 'react-native';

import { AppError } from '../../shared/errors';
import {
  completeGoogleWebRedirect,
  GOOGLE_DISCOVERY,
  parseJwtPayload,
  performGoogleOAuthFlow,
} from './googleAuth';
import * as googleConfig from './googleConfig';

jest.mock('expo-crypto', () => ({
  randomUUID: jest.fn(() => 'mock-uuid-nonce'),
}));

jest.mock('expo-auth-session', () => ({
  AuthRequest: jest.fn(),
  exchangeCodeAsync: jest.fn(),
  ResponseType: { Code: 'code', IdToken: 'id_token' },
  CodeChallengeMethod: { S256: 'S256' },
  makeRedirectUri: jest.fn(() => 'perseida://oauth/callback'),
}));

function toBase64Url(str: string): string {
  if (typeof btoa === 'function') {
    return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  const maybeBuffer = (
    globalThis as unknown as {
      Buffer?: { from: (s: string) => { toString: (e: string) => string } };
    }
  ).Buffer;
  return maybeBuffer ? maybeBuffer.from(str).toString('base64url') : '';
}

describe('googleAuth · performGoogleOAuthFlow', () => {
  const mockPromptAsync = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(googleConfig, 'getGoogleClientId').mockReturnValue('mock-client-id');
    jest.spyOn(googleConfig, 'getGoogleRedirectUri').mockReturnValue('perseida://oauth/callback');

    (AuthRequest as unknown as jest.Mock).mockImplementation(() => ({
      promptAsync: mockPromptAsync,
      codeVerifier: 'mock-code-verifier',
      state: 'mock-csrf-state',
    }));
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('TG-43 Criteri 1: configures AuthRequest with PKCE (S256) and correct scopes', async () => {
    mockPromptAsync.mockResolvedValueOnce({
      type: 'success',
      params: { code: 'valid-code', state: 'mock-csrf-state' },
    });
    (exchangeCodeAsync as jest.Mock).mockResolvedValueOnce({
      idToken: 'valid-id-token',
    });

    const result = await performGoogleOAuthFlow();

    expect(AuthRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        clientId: 'mock-client-id',
        redirectUri: 'perseida://oauth/callback',
        responseType: ResponseType.Code,
        scopes: ['openid', 'profile', 'email'],
        usePKCE: true,
        codeChallengeMethod: CodeChallengeMethod.S256,
      }),
    );
    expect(result).toEqual({ type: 'success', idToken: 'valid-id-token' });
  });

  it('TG-43 Criteri 2: exchanges code and verifier directly with Google on successful authorization without client_secret', async () => {
    mockPromptAsync.mockResolvedValueOnce({
      type: 'success',
      params: { code: 'auth-code-123', state: 'mock-csrf-state' },
    });
    (exchangeCodeAsync as jest.Mock).mockResolvedValueOnce({
      idToken: 'google-id-token-xyz',
    });

    const result = await performGoogleOAuthFlow();

    expect(exchangeCodeAsync).toHaveBeenCalledWith(
      {
        clientId: 'mock-client-id',
        code: 'auth-code-123',
        redirectUri: 'perseida://oauth/callback',
        extraParams: {
          code_verifier: 'mock-code-verifier',
        },
      },
      GOOGLE_DISCOVERY,
    );
    expect(result).toEqual({ type: 'success', idToken: 'google-id-token-xyz' });
  });

  it('TG-43 Criteri 5: returns cancel when user cancels or dismisses the browser', async () => {
    mockPromptAsync.mockResolvedValueOnce({ type: 'cancel' });

    const result = await performGoogleOAuthFlow();

    expect(result).toEqual({ type: 'cancel' });
    expect(exchangeCodeAsync).not.toHaveBeenCalled();
  });

  it('TG-43 Criteri 5: returns cancel when window is dismissed', async () => {
    mockPromptAsync.mockResolvedValueOnce({ type: 'dismiss' });

    const result = await performGoogleOAuthFlow();

    expect(result).toEqual({ type: 'cancel' });
    expect(exchangeCodeAsync).not.toHaveBeenCalled();
  });

  it('TG-43 Criteri 5: returns error when auth session encounters an error', async () => {
    mockPromptAsync.mockResolvedValueOnce({
      type: 'error',
      error: { message: 'access_denied' },
    });

    const result = await performGoogleOAuthFlow();

    expect(result.type).toBe('error');
    if (result.type === 'error') {
      expect(result.error).toBeInstanceOf(AppError);
      expect(result.error.code).toBe('IDENTITY_PROVIDER_UNAVAILABLE');
    }
  });

  it('TG-43 Criteri 2: returns error when response state does not match request state (CSRF prevention)', async () => {
    mockPromptAsync.mockResolvedValueOnce({
      type: 'success',
      params: { code: 'auth-code-123', state: 'tampered-csrf-state' },
    });

    const result = await performGoogleOAuthFlow();

    expect(result.type).toBe('error');
    if (result.type === 'error') {
      expect(result.error).toBeInstanceOf(AppError);
      expect(result.error.code).toBe('INVALID_GOOGLE_TOKEN');
    }
    expect(exchangeCodeAsync).not.toHaveBeenCalled();
  });

  it('TG-43 Criteri 5: returns error when Google does not return an authorization code', async () => {
    mockPromptAsync.mockResolvedValueOnce({
      type: 'success',
      params: { state: 'mock-csrf-state' },
    });

    const result = await performGoogleOAuthFlow();

    expect(result.type).toBe('error');
    if (result.type === 'error') {
      expect(result.error).toBeInstanceOf(AppError);
      expect(result.error.code).toBe('INVALID_GOOGLE_TOKEN');
    }
  });

  it('TG-43 Criteri 5: returns error when token exchange does not return an id_token', async () => {
    mockPromptAsync.mockResolvedValueOnce({
      type: 'success',
      params: { code: 'auth-code-123', state: 'mock-csrf-state' },
    });
    (exchangeCodeAsync as jest.Mock).mockResolvedValueOnce({});

    const result = await performGoogleOAuthFlow();

    expect(result.type).toBe('error');
    if (result.type === 'error') {
      expect(result.error).toBeInstanceOf(AppError);
      expect(result.error.code).toBe('INVALID_GOOGLE_TOKEN');
    }
  });

  it('TG-342: returns GOOGLE_SIGN_IN_EXPO_GO inside Expo Go without opening the browser', async () => {
    const original = Constants.executionEnvironment;
    // @ts-expect-error executionEnvironment is read-only in the typings
    Constants.executionEnvironment = 'storeClient';
    try {
      const result = await performGoogleOAuthFlow();

      expect(result.type).toBe('error');
      if (result.type === 'error') {
        expect(result.error.code).toBe('GOOGLE_SIGN_IN_EXPO_GO');
        expect(result.error.retryable).toBe(false);
      }
      expect(mockPromptAsync).not.toHaveBeenCalled();
    } finally {
      Constants.executionEnvironment = original;
    }
  });

  it('TG-43 Criteri 1: returns error if client ID is missing for platform', async () => {
    jest.spyOn(googleConfig, 'getGoogleClientId').mockReturnValue('');

    const result = await performGoogleOAuthFlow();

    expect(result.type).toBe('error');
    if (result.type === 'error') {
      expect(result.error).toBeInstanceOf(AppError);
      expect(result.error.code).toBe('GOOGLE_SIGN_IN_UNAVAILABLE');
    }
    expect(mockPromptAsync).not.toHaveBeenCalled();
  });

  describe('TG-849 Web: full-page redirect (COOP same-origin cuts the popup off its opener)', () => {
    const browser = globalThis as unknown as {
      sessionStorage?: Storage;
      location?: { assign: jest.Mock };
    };
    let store: Map<string, string>;
    let assign: jest.Mock;
    const mockMakeAuthUrlAsync = jest.fn();
    const originalOS = Platform.OS;

    function token(payload: Record<string, unknown>): string {
      return `eyJhbGciOiJSUzI1NiJ9.${toBase64Url(JSON.stringify(payload))}.mock-sig`;
    }

    beforeEach(() => {
      Platform.OS = 'web';
      store = new Map();
      browser.sessionStorage = {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => void store.set(key, value),
        removeItem: (key: string) => void store.delete(key),
      } as Storage;
      assign = jest.fn();
      browser.location = { assign };
      mockMakeAuthUrlAsync.mockResolvedValue('https://accounts.google.com/o/oauth2/v2/auth?x=1');
      (AuthRequest as unknown as jest.Mock).mockImplementation(() => ({
        promptAsync: mockPromptAsync,
        makeAuthUrlAsync: mockMakeAuthUrlAsync,
        state: 'mock-csrf-state',
      }));
    });

    afterEach(() => {
      Platform.OS = originalOS;
      delete browser.sessionStorage;
      delete browser.location;
    });

    it('asks Google for an id_token with a nonce and leaves the page instead of opening a popup', async () => {
      const result = await performGoogleOAuthFlow();

      expect(AuthRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          responseType: 'id_token',
          usePKCE: false,
          extraParams: { nonce: 'mock-uuid-nonce' },
        }),
      );
      expect(mockMakeAuthUrlAsync).toHaveBeenCalledWith(GOOGLE_DISCOVERY);
      expect(assign).toHaveBeenCalledWith('https://accounts.google.com/o/oauth2/v2/auth?x=1');
      expect(mockPromptAsync).not.toHaveBeenCalled();
      expect(result).toEqual({ type: 'redirect' });
    });

    it('returns the id_token when state and nonce match what was saved before leaving', async () => {
      await performGoogleOAuthFlow();
      const idToken = token({ nonce: 'mock-uuid-nonce', sub: 'web-user' });

      const result = completeGoogleWebRedirect(`#id_token=${idToken}&state=mock-csrf-state`);

      expect(result).toEqual({ type: 'success', idToken });
    });

    it('uses the saved sign-in only once', async () => {
      await performGoogleOAuthFlow();
      const hash = `#id_token=${token({ nonce: 'mock-uuid-nonce' })}&state=mock-csrf-state`;

      completeGoogleWebRedirect(hash);
      const again = completeGoogleWebRedirect(hash);

      expect(again.type).toBe('error');
      if (again.type === 'error') expect(again.error.code).toBe('INVALID_GOOGLE_TOKEN');
    });

    it.each([
      ['the state differs', `state=other-state`, { nonce: 'mock-uuid-nonce' }],
      ['the nonce differs', `state=mock-csrf-state`, { nonce: 'different-nonce' }],
    ])('rejects the answer when %s', async (_case, stateParam, payload) => {
      await performGoogleOAuthFlow();

      const result = completeGoogleWebRedirect(`#id_token=${token(payload)}&${stateParam}`);

      expect(result.type).toBe('error');
      if (result.type === 'error') expect(result.error.code).toBe('INVALID_GOOGLE_TOKEN');
    });

    it('rejects an answer that no sign-in of this tab started', () => {
      const result = completeGoogleWebRedirect(
        `#id_token=${token({ nonce: 'mock-uuid-nonce' })}&state=mock-csrf-state`,
      );

      expect(result.type).toBe('error');
      if (result.type === 'error') expect(result.error.code).toBe('INVALID_GOOGLE_TOKEN');
    });

    it('rejects an answer without id_token', async () => {
      await performGoogleOAuthFlow();

      const result = completeGoogleWebRedirect('#state=mock-csrf-state');

      expect(result.type).toBe('error');
      if (result.type === 'error') expect(result.error.code).toBe('INVALID_GOOGLE_TOKEN');
    });

    it('treats access_denied as a cancellation', async () => {
      await performGoogleOAuthFlow();

      expect(completeGoogleWebRedirect('#error=access_denied&state=mock-csrf-state')).toEqual({
        type: 'cancel',
      });
    });

    it('treats any other Google error as the provider being unavailable', async () => {
      await performGoogleOAuthFlow();

      const result = completeGoogleWebRedirect('#error=server_error&state=mock-csrf-state');

      expect(result.type).toBe('error');
      if (result.type === 'error') expect(result.error.code).toBe('IDENTITY_PROVIDER_UNAVAILABLE');
    });
  });

  it('parseJwtPayload: safely decodes valid payload and returns null for invalid tokens', () => {
    const payload = { sub: 'user-1', name: 'Alex' };
    const validJwt = `header.${toBase64Url(JSON.stringify(payload))}.signature`;

    expect(parseJwtPayload(validJwt)).toEqual(payload);
    expect(parseJwtPayload('invalid-token')).toBeNull();
    expect(parseJwtPayload('')).toBeNull();
  });
});
