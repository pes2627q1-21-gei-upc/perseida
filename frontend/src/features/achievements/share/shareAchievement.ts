import type { TFunction } from 'i18next';
import { Share } from 'react-native';

import { AppError } from '../../../shared/errors';

/**
 * Opens the share menu of the device with the text of an unlocked achievement, in the language
 * of the app (`t`). Closing the menu without sending is not an error: the system answers
 * `dismissedAction` on iOS and Android and the browser rejects with an `AbortError`. Any other
 * failure becomes an AppError, never the technical text of the system.
 *
 * A browser without a share menu (no `navigator.share`, TG-930) gets the text copied to the
 * clipboard instead and the answer is `'copied'`; a copy is not a share, so it is not recorded.
 *
 * Once it is sent, `record` tells the server, so it counts for the sharing fites (TG-862); if
 * that fails the share has still happened, so it is not an error.
 */
export async function shareAchievement(
  name: string,
  t: TFunction,
  record?: () => Promise<void>,
): Promise<'copied' | undefined> {
  const message = t('achievements.shareText', { name });
  // On the web react-native-web returns navigator.share(), which resolves without a result.
  let result: Awaited<ReturnType<typeof Share.share>> | undefined;
  try {
    result = await Share.share({ message });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') return;
    try {
      await navigator.clipboard.writeText(message);
      return 'copied';
    } catch {
      throw new AppError({ kind: 'http', code: 'SHARE_FAILED', status: 0, retryable: true });
    }
  }
  if (result?.action === Share.dismissedAction || !record) return;
  try {
    await record();
  } catch {
    // Counting it is a bonus: the fita was shared all the same.
  }
}
