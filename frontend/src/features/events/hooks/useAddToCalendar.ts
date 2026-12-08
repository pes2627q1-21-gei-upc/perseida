import { useMutation } from '@tanstack/react-query';

import type { AppError } from '../../../shared/errors';
import { exportEventCalendar } from '../api/calendar';

/** Hands the .ics of an event to the calendar (TG-76): share sheet on the phone, download on the web. */
export function useAddToCalendar() {
  return useMutation<void, AppError, string>({ mutationFn: exportEventCalendar });
}
