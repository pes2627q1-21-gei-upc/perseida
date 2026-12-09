import { queryClient } from '../../shared/api/queryClient';
import { type OutboxEntry, registerExecutor } from '../../shared/offline/outbox';
import { isResource } from '../offline/isResource';
import {
  createOuting,
  deleteOuting,
  type OutingChanges,
  type OutingDraft,
  updateOuting,
} from './api/outings';
import { outingKeys } from './hooks/useOutings';

/** Like the hooks: after any change every list and detail of the outings is stale. */
const invalidates = () => [outingKeys.all];

/**
 * After a STALE_WRITE, the detail shows the outing as it is now on the server; without one in the
 * answer, the detail is read again.
 */
function onStale(entry: OutboxEntry, current: unknown) {
  const detail = outingKeys.detail(entry.resourceKey!);
  if (isResource(current)) queryClient.setQueryData(detail, current);
  else void queryClient.invalidateQueries({ queryKey: detail });
}

/** A stale delete also brings the outing back to the lists it was taken out of. */
function onStaleDelete(entry: OutboxEntry, current: unknown) {
  onStale(entry, current);
  void queryClient.invalidateQueries({ queryKey: [...outingKeys.all, 'list'] });
}

/** TG-66: what the outbox kept of the outings is sent with the same API functions. */
export function registerOutingExecutors(): void {
  registerExecutor('outing.create', {
    send: async ({ payload }) => void (await createOuting(payload as OutingDraft)),
    invalidates,
  });
  registerExecutor('outing.update', {
    send: async ({ resourceKey, payload }) =>
      void (await updateOuting(resourceKey!, payload as OutingChanges)),
    invalidates,
    onStale,
  });
  registerExecutor('outing.delete', {
    send: ({ resourceKey, payload }) =>
      deleteOuting(resourceKey!, payload.client_updated_at as string),
    invalidates,
    onStale: onStaleDelete,
  });
}
