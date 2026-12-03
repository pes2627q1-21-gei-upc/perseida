import { api } from '../../../../shared/api/client';
import type { components, operations } from '../../../../shared/api/schema';
import { AppError } from '../../../../shared/errors';
import { withSession } from '../../../auth/api/authorized';

export type UsageMetrics = components['schemas']['UsageMetricsResponse'];
export type SupervisedEvent = components['schemas']['SupervisedEventResponse'];
export type SupervisedEventPage = components['schemas']['SupervisedEventPageResponse'];
export type SupervisedCategory = NonNullable<
  NonNullable<operations['list_supervised_events']['parameters']['query']>['category']
>;

/** Filter of the list of events; dates are UTC days (YYYY-MM-DD), both included. */
export interface EventQuery {
  category?: SupervisedCategory;
  startsFrom?: string;
  startsTo?: string;
}

function invalidResponse(status: number): AppError {
  return new AppError({ kind: 'http', code: 'INVALID_RESPONSE', status, retryable: false });
}

/** Usage figures of the platform (GET /api/admin/metrics, TG-79); admins and moderators only. */
export async function getUsageMetrics(): Promise<UsageMetrics> {
  return withSession(async (headers) => {
    const { data, response } = await api.GET('/api/admin/metrics', { headers });
    if (!data) throw invalidResponse(response.status);
    return data;
  });
}

/** One page of published events with their activity (GET /api/admin/events, TG-79). */
export async function listSupervisedEvents(
  query: EventQuery,
  cursor?: string,
): Promise<SupervisedEventPage> {
  return withSession(async (headers) => {
    const { data, response } = await api.GET('/api/admin/events', {
      params: {
        query: {
          category: query.category,
          starts_from: query.startsFrom,
          starts_to: query.startsTo,
          cursor,
        },
      },
      headers,
    });
    if (!data) throw invalidResponse(response.status);
    return data;
  });
}
