import { useEffect, useState } from 'react';

import { list, type OutboxEntry, subscribe } from '../../shared/offline/outbox';

/** The messages already show in their conversation, with their own retry and discard. */
const SHOWN_ELSEWHERE = new Set(['chat.message', 'dm.message']);
const NONE: OutboxEntry[] = [];

/** The operations of the person that wait in the outbox or failed, the oldest first (TG-66). */
export function useOutboxEntries(userId: string | undefined): OutboxEntry[] {
  const [read, setRead] = useState<{ userId: string; entries: OutboxEntry[] }>();

  useEffect(() => {
    if (!userId) return;
    let active = true;
    // Only the answer of the last read counts: an earlier one may arrive after it.
    let latest = 0;
    const load = () => {
      const current = ++latest;
      list(userId)
        .then((entries) => {
          if (!active || current !== latest) return;
          setRead({ userId, entries: entries.filter(({ kind }) => !SHOWN_ELSEWHERE.has(kind)) });
        })
        .catch(() => undefined);
    };
    load();
    const unsubscribe = subscribe(load);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [userId]);

  return read && read.userId === userId ? read.entries : NONE;
}
