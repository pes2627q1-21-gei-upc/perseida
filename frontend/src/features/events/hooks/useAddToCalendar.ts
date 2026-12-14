import { useMutation, useQueryClient } from '@tanstack/react-query';

import type { AppError } from '../../../shared/errors';
import { achievementKeys } from '../../achievements/hooks/useMyAchievements';
import { exportEventCalendar } from '../api/calendar';

/**
 * Hands the .ics of an event to the calendar (TG-76): share sheet on the phone, download on the web.
 * Once exported, the achievements are read again, so a counter already on screen moves (TG-862).
 */
export function useAddToCalendar() {
  const client = useQueryClient();
  return useMutation<void, AppError, string>({
    mutationFn: exportEventCalendar,
    onSuccess: () => client.invalidateQueries({ queryKey: achievementKeys.mine() }),
  });
}
