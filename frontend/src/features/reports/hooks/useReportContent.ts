import { useMutation } from '@tanstack/react-query';

import type { AppError } from '../../../shared/errors';
import { type CreateReportParams, type Report, createReport } from '../api/reports';

/**
 * Sends a report of a piece of content (TG-80). Never retried: sending it twice would be worse
 * than failing once, so the person sees why and decides.
 */
export function useReportContent() {
  return useMutation<Report, AppError, CreateReportParams>({
    mutationFn: createReport,
    retry: false,
  });
}
