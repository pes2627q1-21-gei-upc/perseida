import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import type { AppError } from '../../../shared/errors';
import {
  type Report,
  type ReportPage,
  type ReportStatus,
  type ReportedContentType,
  type ResolvedStatus,
  listReports,
  resolveReport,
} from '../api/reports';

export const reportKeys = {
  all: ['reports'] as const,
  queue: (status: ReportStatus, contentType: ReportedContentType | undefined) =>
    [...reportKeys.all, 'queue', status, contentType ?? 'all'] as const,
};

// One retry, and only when the error is transient (network, 408, 429, 5xx).
function retryOnceIfTransient(failureCount: number, error: AppError): boolean {
  return failureCount < 1 && error.retryable;
}

interface QueueFilters {
  status: ReportStatus;
  contentType?: ReportedContentType;
}

/** Reports of the moderation queue, oldest first, one page per cursor (TG-80). Online only. */
export function useReportsQueue({ status, contentType }: QueueFilters) {
  return useInfiniteQuery<
    ReportPage,
    AppError,
    { pages: ReportPage[]; pageParams: (string | undefined)[] },
    ReturnType<typeof reportKeys.queue>,
    string | undefined
  >({
    queryKey: reportKeys.queue(status, contentType),
    queryFn: ({ pageParam }) => listReports({ status, contentType, cursor: pageParam }),
    initialPageParam: undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    retry: retryOnceIfTransient,
    // Every change of the result renders again, not only the ones of the properties already read:
    // the queue is refetched after each resolution.
    notifyOnChangeProps: 'all',
  });
}

/**
 * Resolves a report; then the queue is fetched again, because the server decides what is left
 * (also after a refusal: a 409 or 404 means the row on screen is stale).
 */
export function useResolveReport() {
  const queryClient = useQueryClient();
  return useMutation<Report, AppError, { reportId: string; status: ResolvedStatus }>({
    mutationFn: ({ reportId, status }) => resolveReport(reportId, status),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: reportKeys.all });
    },
  });
}
