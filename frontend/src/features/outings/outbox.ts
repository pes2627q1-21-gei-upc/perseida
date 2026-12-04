import { queryClient } from '../../shared/api/queryClient';
import { type OutboxEntry, registerExecutor } from '../../shared/offline/outbox';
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

/** After a STALE_WRITE, the detail shows the outing as it is now on the server. */
function onStale(entry: OutboxEntry, current: unknown) {
  queryClient.setQueryData(outingKeys.detail(entry.resourceKey!), current);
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
    onStale,
  });
}
