import { api } from '../../../shared/api/client';
import type { components } from '../../../shared/api/schema';
import { AppError } from '../../../shared/errors';
import { authHeaders } from '../../auth/authHeaders';

export type Report = components['schemas']['ReportResponse'];
export type ReportPage = components['schemas']['ReportPageResponse'];
export type ReportStatus = components['schemas']['ReportStatus'];
export type ReportedContentType = components['schemas']['ReportedContentType'];
export type ReportReason = components['schemas']['ReportReason'];

/** What the moderator can resolve a pending report as. */
export type ResolvedStatus = Exclude<ReportStatus, 'pending'>;

export interface ListReportsParams {
  /** `pending` when not given: the moderation queue. */
  status?: ReportStatus;
  /** Every type of content when not given. */
  contentType?: ReportedContentType;
  /** `next_cursor` of the previous page. */
  cursor?: string;
}

function invalidResponse(status: number): AppError {
  // 2xx without a body: treat as an unusable response, not as a crash.
  return new AppError({ kind: 'http', code: 'INVALID_RESPONSE', status, retryable: false });
}

// Both endpoints need a session with the role of moderator or administrator (TG-80): see authHeaders.

/** One page of the reports of the queue, oldest first. */
export async function listReports({
  status = 'pending',
  contentType,
  cursor,
}: ListReportsParams): Promise<ReportPage> {
  const { data, response } = await api.GET('/api/admin/reports', {
    params: { query: { status, content_type: contentType, cursor } },
    headers: await authHeaders(),
  });
  if (!data) throw invalidResponse(response.status);
  return data;
}

/** Marks a pending report as reviewed or dismissed; the server answers 409 if it already was. */
export async function resolveReport(reportId: string, status: ResolvedStatus): Promise<Report> {
  const { data, response } = await api.PATCH('/api/admin/reports/{report_id}', {
    params: { path: { report_id: reportId } },
    body: { status },
    headers: await authHeaders(),
  });
  if (!data) throw invalidResponse(response.status);
  return data;
}
