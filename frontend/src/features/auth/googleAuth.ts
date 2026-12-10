import {
  AuthRequest,
  CodeChallengeMethod,
  ResponseType,
  exchangeCodeAsync,
  type DiscoveryDocument,
} from 'expo-auth-session';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Crypto from 'expo-crypto';
import { Platform } from 'react-native';

import { AppError, networkError } from '../../shared/errors';
import { getGoogleClientId, getGoogleRedirectUri } from './googleConfig';

export const GOOGLE_DISCOVERY: DiscoveryDocument = {
  authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
  tokenEndpoint: 'https://oauth2.googleapis.com/token',
  revocationEndpoint: 'https://oauth2.googleapis.com/revoke',
};

export type GoogleOAuthResult =
  | { type: 'success'; idToken: string }
  | { type: 'cancel' }
  | { type: 'error'; error: AppError }
  // Web only: the page has left for Google; /oauth/callback finishes the sign-in (TG-849).
  | { type: 'redirect' };

/** What the web sign-in saves before leaving for Google, to check the answer on its return. */
const WEB_PENDING_KEY = 'perseida.googleSignIn';

interface WebPendingSignIn {
  state: string;
  nonce: string;
}

interface BrowserGlobals {
  sessionStorage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  location?: { assign: (url: string) => void };
}

function invalidGoogleToken(): GoogleOAuthResult {
  return {
    type: 'error',
    error: new AppError({
      kind: 'http',
      code: 'INVALID_GOOGLE_TOKEN',
      status: 401,
      retryable: false,
    }),
  };
}

function providerUnavailable(): GoogleOAuthResult {
  return {
    type: 'error',
    error: new AppError({
      kind: 'http',
      code: 'IDENTITY_PROVIDER_UNAVAILABLE',
      status: 503,
      retryable: true,
    }),
  };
}

function readWebPending(raw: string | null): WebPendingSignIn | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<WebPendingSignIn>;
    return typeof value.state === 'string' && typeof value.nonce === 'string'
      ? { state: value.state, nonce: value.nonce }
      : null;
  } catch {
    return null;
  }
}

/**
 * Web: checks the answer Google left in the fragment of /oauth/callback against the state and
 * nonce saved before leaving, and forgets them (one use). The page is cross-origin isolated (COOP
 * same-origin, for expo-sqlite), so the sign-in is a full-page redirect and not a popup: a popup
 * loses `window.opener` on its way through Google (TG-849).
 */
export function completeGoogleWebRedirect(hash: string): GoogleOAuthResult {
  const storage = (globalThis as BrowserGlobals).sessionStorage;
  const pending = readWebPending(storage?.getItem(WEB_PENDING_KEY) ?? null);
  storage?.removeItem(WEB_PENDING_KEY);

  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const error = params.get('error');
  if (error === 'access_denied') return { type: 'cancel' };
  if (!pending || params.get('state') !== pending.state) return invalidGoogleToken();
  if (error) return providerUnavailable();

  const idToken = params.get('id_token');
  if (!idToken || parseJwtPayload(idToken)?.nonce !== pending.nonce) return invalidGoogleToken();
  return { type: 'success', idToken };
}

/**
 * Safely decodes the payload of a JWT without verifying signature (verified by backend via JWKS).
 */
export function parseJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const parts = token.split('.');
    if (parts.length < 2) return null;
    let base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    while (base64.length % 4) {
      base64 += '=';
    }
    const json =
      typeof atob === 'function'
        ? atob(base64)
        : (
            globalThis as unknown as {
              Buffer?: { from: (s: string, enc: string) => { toString: (e: string) => string } };
            }
          ).Buffer?.from(base64, 'base64').toString('utf-8');
    if (!json) return null;
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * Executes the Google OAuth2 authorization flow:
 * - On native devices (Android/iOS): RFC 7636 PKCE flow exchanging authorization code
 *   directly with Google for the id_token without client_secret.
 * - On web: OpenID Connect implicit flow (response_type=id_token) to avoid Google
 *   rejecting code exchange for public web client IDs without client_secret, as a full-page
 *   redirect (returns `redirect`; see completeGoogleWebRedirect).
 */
export async function performGoogleOAuthFlow(): Promise<GoogleOAuthResult> {
  // Expo Go uses an exp:// redirect that Google never accepts; it needs a development build.
  if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) {
    return {
      type: 'error',
      error: new AppError({
        kind: 'http',
        code: 'GOOGLE_SIGN_IN_EXPO_GO',
        status: 0,
        retryable: false,
      }),
    };
  }

  const clientId = getGoogleClientId();
  if (!clientId) {
    return {
      type: 'error',
      error: new AppError({
        kind: 'http',
        code: 'GOOGLE_SIGN_IN_UNAVAILABLE',
        status: 0,
        retryable: false,
      }),
    };
  }

  const redirectUri = getGoogleRedirectUri();
  const isWeb = Platform.OS === 'web';
  const webNonce = isWeb ? Crypto.randomUUID() : undefined;

  const request = new AuthRequest({
    clientId,
    scopes: ['openid', 'profile', 'email'],
    responseType: isWeb ? ResponseType.IdToken : ResponseType.Code,
    redirectUri,
    usePKCE: !isWeb,
    codeChallengeMethod: isWeb ? undefined : CodeChallengeMethod.S256,
    extraParams: webNonce ? { nonce: webNonce } : undefined,
  });

  // Web: leave for Google in this tab; /oauth/callback checks the answer (TG-849).
  if (isWeb && webNonce) {
    const url = await request.makeAuthUrlAsync(GOOGLE_DISCOVERY);
    const browser = globalThis as BrowserGlobals;
    const pending: WebPendingSignIn = { state: request.state, nonce: webNonce };
    browser.sessionStorage?.setItem(WEB_PENDING_KEY, JSON.stringify(pending));
    browser.location?.assign(url);
    return { type: 'redirect' };
  }

  const authResponse = await request.promptAsync(GOOGLE_DISCOVERY);

  if (authResponse.type === 'cancel' || authResponse.type === 'dismiss') {
    return { type: 'cancel' };
  }

  if (authResponse.type !== 'success') {
    return providerUnavailable();
  }

  const { state } = authResponse.params;
  if (request.state && state !== request.state) {
    return invalidGoogleToken();
  }

  // Native platforms (Android/iOS): exchange code + code_verifier for id_token
  const { code } = authResponse.params;
  if (!code) {
    return {
      type: 'error',
      error: new AppError({
        kind: 'http',
        code: 'INVALID_GOOGLE_TOKEN',
        status: 401,
        retryable: false,
      }),
    };
  }

  try {
    const tokenResult = await exchangeCodeAsync(
      {
        clientId,
        code,
        redirectUri,
        extraParams: {
          code_verifier: request.codeVerifier ?? '',
        },
      },
      GOOGLE_DISCOVERY,
    );

    if (!tokenResult.idToken) {
      return {
        type: 'error',
        error: new AppError({
          kind: 'http',
          code: 'INVALID_GOOGLE_TOKEN',
          status: 401,
          retryable: false,
        }),
      };
    }

    return { type: 'success', idToken: tokenResult.idToken };
  } catch {
    return {
      type: 'error',
      error: networkError(),
    };
  }
}
