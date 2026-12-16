import { useCallback, useSyncExternalStore } from 'react';

import { listWaiting, subscribe } from '../../../shared/offline/outbox';
import { FOLLOW_KIND } from './followOverlay';

const NONE: ReadonlySet<string> = new Set();

interface Watch {
  ids: ReadonlySet<string>;
  listeners: Set<() => void>;
  stop: () => void;
}

/** One watch per person, shared by every button: the outbox is read once per change of it. */
const watches = new Map<string, Watch>();

function sameIds(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  return a.size === b.size && [...a].every((id) => b.has(id));
}

function open(meId: string): Watch {
  const watch: Watch = { ids: NONE, listeners: new Set(), stop: () => undefined };
  let latest = 0;
  const read = () => {
    const current = ++latest;
    listWaiting(meId, [FOLLOW_KIND])
      .then((rows) => {
        const ids = new Set(rows.map((row) => row.payload.user_id as string));
        if (current !== latest || sameIds(ids, watch.ids)) return;
        watch.ids = ids;
        watch.listeners.forEach((listener) => listener());
      })
      .catch(() => undefined);
  };
  read();
  const unsubscribe = subscribe(read);
  watch.stop = () => {
    // A read still on its way is not shown: nobody is watching.
    latest += 1;
    unsubscribe();
  };
  return watch;
}

/**
 * The users over whom the person has a follow or unfollow waiting or on its way in the outbox
 * (TG-62); the failed ones do not count. Shared: however many buttons ask, one subscription to the
 * outbox and one read per change. Empty while the person is not known.
 */
export function usePendingFollowIds(meId: string | undefined): ReadonlySet<string> {
  // Stable between renders: a new function would unsubscribe and subscribe on each one.
  const subscribeToWatch = useCallback(
    (onChange: () => void) => {
      if (!meId) return () => undefined;
      const watch = watches.get(meId) ?? open(meId);
      watches.set(meId, watch);
      watch.listeners.add(onChange);
      return () => {
        watch.listeners.delete(onChange);
        if (watch.listeners.size > 0) return;
        watch.stop();
        watches.delete(meId);
      };
    },
    [meId],
  );
  return useSyncExternalStore(subscribeToWatch, () =>
    meId ? (watches.get(meId)?.ids ?? NONE) : NONE,
  );
}
