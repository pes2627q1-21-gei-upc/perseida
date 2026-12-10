import { registerExecutor } from '../../shared/offline/outbox';
import { achievementKeys } from '../achievements/hooks/useMyAchievements';
import { publicUserKeys } from '../profile/hooks/usePublicUser';
import { followUser, unfollowUser } from './api/follows';
import { followKeys } from './hooks/followKeys';

/** TG-62: what the outbox kept of the follows is sent with the same API functions. */
export function registerFollowExecutors(): void {
  registerExecutor('follow.set', {
    send: ({ payload }) =>
      payload.following
        ? followUser(payload.user_id as string)
        : unfollowUser(payload.user_id as string),
    // The own follows, the public profile of that user (counters) and the follower achievements.
    invalidates: ({ payload }) => [
      followKeys.mine(),
      publicUserKeys.one(payload.user_id as string),
      achievementKeys.mine(),
      // The lists of followers and followed of anyone may show this change.
      followKeys.lists(),
    ],
  });
}
