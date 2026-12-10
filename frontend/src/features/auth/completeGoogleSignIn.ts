import { Platform } from 'react-native';

import { canAccessAdmin } from '../admin/canAccessAdmin';
import { queryClient } from '../../shared/api/queryClient';
import { isAppError } from '../../shared/errors';
import { type CurrentUser, getCurrentUser } from './api/getCurrentUser';
import { signInWithGoogle } from './api/googleSignIn';
import { refreshSession } from './api/refreshToken';
import { prepareOfflineForSignIn } from './session';
import { saveTokens } from './tokenStorage';

export type HomeRoute = '/panel' | '/(app)';

// An expired access token (401) is renewed once, so a person with a valid refresh token is not
// mistaken for one without a profile.
async function readProfile(): Promise<CurrentUser> {
  try {
    return await getCurrentUser();
  } catch (error) {
    if (!isAppError(error) || error.status !== 401) throw error;
    if (!(await refreshSession())) throw error;
    return getCurrentUser();
  }
}

// The web build is the admin panel: staff go to it, any other account to the mobile app
// (TG-77 criteri 2). If the profile cannot be read, the (app) guard decides what happens next.
export async function homeRoute(): Promise<HomeRoute> {
  if (Platform.OS !== 'web') return '/(app)';
  try {
    const user = await readProfile();
    return canAccessAdmin(user.role) ? '/panel' : '/(app)';
  } catch {
    return '/(app)';
  }
}

/**
 * Exchanges the Google id_token for a Perseida session and returns where to go next. Used by the
 * sign-in screen and, on the web, by /oauth/callback (TG-849).
 */
export async function completeGoogleSignIn(idToken: string): Promise<HomeRoute> {
  const tokens = await signInWithGoogle(idToken);
  // A session may have ended without wiping (tokens lost): the same person keeps the queue not
  // yet sent, whoever else signs in finds nothing of the person before (TG-66, criteri 7).
  await prepareOfflineForSignIn(tokens.access_token);
  queryClient.clear();
  await saveTokens({
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
  });
  return homeRoute();
}
