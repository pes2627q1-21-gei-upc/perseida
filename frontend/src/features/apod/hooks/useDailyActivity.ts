import { useQueryClient } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';

import { achievementKeys } from '../../achievements/hooks/useMyAchievements';
import { registerDailyActivity } from '../api/registerDailyActivity';

/**
 * Each time the image of the day gains focus, today counts for the streak (TG-862). The APOD
 * itself may come from the cache, even the next day, so its request cannot be what counts.
 *
 * Then the achievements are refreshed: the profile stays mounted in the tabs and would keep
 * «Primera llum» at 0/1. It is best effort: offline or on a server error the screen carries on.
 */
export function useDailyActivity() {
  const client = useQueryClient();
  useFocusEffect(
    useCallback(() => {
      registerDailyActivity()
        .then((counted) => {
          if (counted) void client.invalidateQueries({ queryKey: achievementKeys.mine() });
        })
        .catch(() => undefined);
    }, [client]),
  );
}
