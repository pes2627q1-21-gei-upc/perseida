import { listWaiting } from '../../../shared/offline/outbox';

export const FOLLOW_KIND = 'follow.set';

/**
 * The ids the person follows once her changes still in the outbox are counted (TG-62): what she did
 * and the server has not heard of is not undone by a read. The rows go oldest first, so the last
 * intent over a user is the one that stays.
 */
export async function overlayWaitingFollows(meId: string, serverIds: string[]): Promise<string[]> {
  const rows = await listWaiting(meId, [FOLLOW_KIND]);
  const ids = new Set(serverIds);
  for (const { payload } of rows) {
    const id = payload.user_id as string;
    if (payload.following === false) ids.delete(id);
    else ids.add(id);
  }
  return [...ids];
}
