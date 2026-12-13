import { makeRedirectUri } from 'expo-auth-session';
import { Platform } from 'react-native';

import { getGoogleClientId, getGoogleClientIds, getGoogleRedirectUri } from './googleConfig';

jest.mock('expo-auth-session', () => {
  const actual = jest.requireActual('expo-auth-session');
  return {
    ...actual,
    makeRedirectUri: jest.fn(({ scheme, path } = {}) => `${scheme ?? 'perseida'}://${path ?? ''}`),
  };
});

describe('googleConfig', () => {
  const savedWeb = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
  const savedIos = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
  const savedAndroid = process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID;

  beforeEach(() => {
    process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = 'web-client-id';
    process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID = 'ios-client-id';
    process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID = 'android-client-id';
  });

  afterAll(() => {
    process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = savedWeb;
    process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID = savedIos;
    process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID = savedAndroid;
  });

  it('reads all configured client IDs from environment', () => {
    expect(getGoogleClientIds()).toEqual({
      web: 'web-client-id',
      ios: 'ios-client-id',
      android: 'android-client-id',
    });
  });

  it('returns iOS client ID for ios platform', () => {
    expect(getGoogleClientId('ios')).toBe('ios-client-id');
  });

  it('returns Android client ID for android platform', () => {
    expect(getGoogleClientId('android')).toBe('android-client-id');
  });

  it('returns Web client ID for web platform', () => {
    expect(getGoogleClientId('web')).toBe('web-client-id');
  });

  it('TG-342: does not fall back to the web client ID on native platforms', () => {
    delete process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
    expect(getGoogleClientId('ios')).toBe('');
  });

  it('returns empty string if the web client ID is missing on web', () => {
    delete process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
    expect(getGoogleClientId('web')).toBe('');
  });

  it('generates the app.perseida redirect URI by default', () => {
    delete process.env.EXPO_PUBLIC_GOOGLE_REDIRECT_SCHEME;
    const redirectUri = getGoogleRedirectUri();
    expect(redirectUri).toBe('app.perseida:/oauth/callback');
  });

  it('allows overriding redirect scheme via EXPO_PUBLIC_GOOGLE_REDIRECT_SCHEME and normalizes single slash for package schemes', () => {
    process.env.EXPO_PUBLIC_GOOGLE_REDIRECT_SCHEME = 'app.perseida';
    const redirectUri = getGoogleRedirectUri();
    expect(redirectUri).toBe('app.perseida:/oauth/callback');
    delete process.env.EXPO_PUBLIC_GOOGLE_REDIRECT_SCHEME;
  });

  it('TG-705: on web, includes the base path the SPA is served under', () => {
    const savedBaseUrl = process.env.EXPO_BASE_URL;
    process.env.EXPO_BASE_URL = '/admin';
    const platform = jest.replaceProperty(Platform, 'OS', 'web');
    // Same as the real web implementation: the path is resolved against the origin only.
    jest
      .mocked(makeRedirectUri)
      .mockImplementationOnce((options) =>
        new URL(options?.path ?? '', 'https://perseida.duckdns.org:40431').toString(),
      );

    expect(getGoogleRedirectUri()).toBe('https://perseida.duckdns.org:40431/admin/oauth/callback');

    platform.restore();
    process.env.EXPO_BASE_URL = savedBaseUrl;
  });

  it('TG-705: in development, leaves the base path out because the router does not strip it', () => {
    const savedBaseUrl = process.env.EXPO_BASE_URL;
    const env = process.env as Record<string, string | undefined>;
    const savedNodeEnv = env.NODE_ENV;
    env.EXPO_BASE_URL = '/admin';
    env.NODE_ENV = 'development';
    const platform = jest.replaceProperty(Platform, 'OS', 'web');
    jest
      .mocked(makeRedirectUri)
      .mockImplementationOnce((options) =>
        new URL(options?.path ?? '', 'http://localhost:8081').toString(),
      );

    expect(getGoogleRedirectUri()).toBe('http://localhost:8081/oauth/callback');

    platform.restore();
    env.EXPO_BASE_URL = savedBaseUrl;
    env.NODE_ENV = savedNodeEnv;
  });
});
