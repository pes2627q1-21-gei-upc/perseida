import { useMutation } from '@tanstack/react-query';

import type { AppError } from '../../../shared/errors';
import { exportOutingCalendar } from '../api/calendar';

/** Adds an outing to the calendar (TG-868): share sheet on the phone, download on the web. */
export function useAddOutingToCalendar() {
  return useMutation<void, AppError, string>({ mutationFn: exportOutingCalendar });
}
