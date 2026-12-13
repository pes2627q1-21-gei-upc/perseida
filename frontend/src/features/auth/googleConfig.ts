import { makeRedirectUri } from 'expo-auth-session';
import { Platform } from 'react-native';

export interface GoogleClientIds {
  web?: string;
  ios?: string;
  android?: string;
}

/**
 * Returns the Google OAuth client IDs configured in the environment.
 * Client IDs are public identifiers (RFC 6749) and safe to bundle in client apps.
 */
export function getGoogleClientIds(): GoogleClientIds {
  return {
    web: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || undefined,
    ios: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID || undefined,
    android: process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID || undefined,
  };
}

/**
 * Resolves the appropriate Google Client ID for the current execution platform.
 * Allows passing an explicit platform for testing.
 */
export function getGoogleClientId(platform: typeof Platform.OS = Platform.OS): string {
  const ids = getGoogleClientIds();

  let clientId: string | undefined;
  switch (platform) {
    case 'ios':
      clientId = ids.ios;
      break;
    case 'android':
      clientId = ids.android;
      break;
    case 'web':
    default:
      clientId = ids.web;
      break;
  }

  // No fallback to the web client on native: Google rejects the app.perseida redirect for it.
  return clientId ?? '';
}

/**
 * Returns the redirect URI for the OAuth callback.
 * On native devices (iOS/Android), produces `app.perseida:/oauth/callback`: Google only
 * accepts the app package/bundle id as a custom scheme for native clients.
 * EXPO_PUBLIC_GOOGLE_REDIRECT_SCHEME overrides it (e.g. the reversed iOS client ID).
 * On web, resolves to the browser origin, plus the base path in production builds (TG-705).
 */
export function getGoogleRedirectUri(): string {
  const scheme = process.env.EXPO_PUBLIC_GOOGLE_REDIRECT_SCHEME || 'app.perseida';
  // On web makeRedirectUri resolves against the origin only and drops experiments.baseUrl. Expo Router
  // strips that prefix only outside development, so the dev server must not get it either.
  const stripsBaseUrl = Platform.OS === 'web' && process.env.NODE_ENV !== 'development';
  const basePath = stripsBaseUrl ? (process.env.EXPO_BASE_URL ?? '') : '';
  const uri = makeRedirectUri({
    scheme,
    path: basePath ? `${basePath}/oauth/callback` : 'oauth/callback',
  });

  // Google Cloud native OAuth clients for Android/iOS require single-slash format for package schemes (e.g. app.perseida:/oauth/callback)
  if (scheme.includes('.') && uri.startsWith(`${scheme}://`)) {
    return uri.replace(`${scheme}://`, `${scheme}:/`);
  }

  return uri;
}
