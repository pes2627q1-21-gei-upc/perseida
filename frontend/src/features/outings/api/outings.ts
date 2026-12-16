import { api } from '../../../shared/api/client';
import type { components } from '../../../shared/api/schema';
import { AppError } from '../../../shared/errors';
import { withSession } from '../../auth/api/authorized';
import { authHeaders } from '../../auth/authHeaders';

export type Outing = components['schemas']['OutingResponse'];
export type OutingPage = components['schemas']['OutingPageResponse'];
export type OutingDraft = components['schemas']['OutingCreate'];
export type OutingChanges = components['schemas']['OutingUpdate'];

/** Which outings to list: those of the session, those of an event, or all the future ones. */
export interface OutingFilter {
  mine?: boolean;
  eventId?: string;
}

function invalidResponse(status: number): AppError {
  // 2xx without a body: treat as an unusable response, not as a crash.
  return new AppError({ kind: 'http', code: 'INVALID_RESPONSE', status, retryable: false });
}

/** Every outings endpoint needs a session (TG-629 criterion 4): see authHeaders. */
export async function listOutings(
  { mine, eventId }: OutingFilter,
  cursor?: string,
): Promise<OutingPage> {
  const { data, response } = await api.GET('/api/outings', {
    params: { query: { mine, event_id: eventId, cursor } },
    headers: await authHeaders(),
  });
  if (!data) throw invalidResponse(response.status);
  return data;
}

export async function getOuting(id: string): Promise<Outing> {
  const { data, response } = await api.GET('/api/outings/{outing_id}', {
    params: { path: { outing_id: id } },
    headers: await authHeaders(),
  });
  if (!data) throw invalidResponse(response.status);
  return data;
}

// The writes renew an expired session: they may leave the outbox long after the last read.
export async function createOuting(draft: OutingDraft): Promise<Outing> {
  return withSession(async (headers) => {
    const { data, response } = await api.POST('/api/outings', { body: draft, headers });
    if (!data) throw invalidResponse(response.status);
    return data;
  });
}

/** Only the fields given change; `event_id: null` unlinks the event. */
export async function updateOuting(id: string, changes: OutingChanges): Promise<Outing> {
  return withSession(async (headers) => {
    const { data, response } = await api.PATCH('/api/outings/{outing_id}', {
      params: { path: { outing_id: id } },
      body: changes,
      headers,
    });
    if (!data) throw invalidResponse(response.status);
    return data;
  });
}

/** Like the rest: the error middleware of the client throws an AppError on a problem+json.
 * Takes the person of the session into the outing (idempotent; the answer has no body). */
export async function joinOuting(id: string): Promise<void> {
  await api.PUT('/api/outings/{outing_id}/participation', {
    params: { path: { outing_id: id } },
    headers: await authHeaders(),
  });
}

/** Takes her out of it (idempotent; failures throw an AppError, as above). The author cannot: OUTING_AUTHOR_CANNOT_LEAVE (409). */
export async function leaveOuting(id: string): Promise<void> {
  await api.DELETE('/api/outings/{outing_id}/participation', {
    params: { path: { outing_id: id } },
    headers: await authHeaders(),
  });
}

/** With `clientUpdatedAt`, only if the outing did not change after it (last-write-wins, TG-66). */
export async function deleteOuting(id: string, clientUpdatedAt?: string): Promise<void> {
  await withSession((headers) =>
    api.DELETE('/api/outings/{outing_id}', {
      params: { path: { outing_id: id }, query: { client_updated_at: clientUpdatedAt } },
      headers,
    }),
  );
}
