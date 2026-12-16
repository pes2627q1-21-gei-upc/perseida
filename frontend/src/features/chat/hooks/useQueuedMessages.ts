// TG-792 (correcció 8): la cua de missatges del xat. El nucli `useLiveConversation` només porta la
// part en viu; aquí viuen les bombolles dels missatges que esperen a la cua persistent (el que hi ha
// a `shared/offline/outbox`), i el seu enviament, descart i reintent. No importa cap fitxer de hook
// dels executors: el motor la crida pel tipus d'operació.
import * as Crypto from 'expo-crypto';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  discard as discardEntry,
  drain,
  enqueue,
  listByResource,
  type OutboxEntry,
  retry as retryEntry,
  subscribe as subscribeToOutbox,
} from '../../../shared/offline/outbox';
import type { ChatImage } from '../chatImage';
import type { OutgoingMessage } from '../chatItems';
import { outgoingOf } from '../queuedMessages';

/** What the queue needs from the person: only who is signed in. */
interface QueuePerson {
  id: string;
}

/**
 * The messages of the person that wait in the outbox for this conversation, as bubbles (`pending`,
 * newest first), and what the person does with them: `send` queues a new one and drains the
 * outbox, `retry` sends a failed one again and `discard` drops it. The bubble of a message leaves
 * `pending` as soon as the outbox sends it. Nothing is read or sent while nobody is signed in.
 */
export function useQueuedMessages(
  transportTarget: string,
  outboxKind: string,
  me: QueuePerson | undefined,
) {
  const userId = me?.id;
  // What the outbox keeps for this conversation, oldest first.
  const [queued, setQueued] = useState<OutboxEntry[]>([]);

  // The bubbles come from the outbox, read again on every change of it (TG-792), not from state
  // that React keeps: a message queued before this screen was mounted is there as well. The latest
  // read wins, so an older one that answers later does not put back what was already sent.
  const readSeq = useRef(0);
  useEffect(() => {
    if (!userId) return;
    const read = () => {
      const seq = ++readSeq.current;
      listByResource(userId, transportTarget, outboxKind)
        .then((entries) => {
          if (seq === readSeq.current) setQueued(entries);
        })
        .catch(() => undefined);
    };
    read();
    return subscribeToOutbox(read);
  }, [outboxKind, transportTarget, userId]);

  // A message of this conversation that the outbox sent leaves the bubbles: the core shows it in
  // the history.
  useEffect(() => {
    if (!userId) return;
    return subscribeToOutbox((event) => {
      if (event.type !== 'sent') return;
      const { entry } = event;
      if (
        entry.userId !== userId ||
        entry.resourceKey !== transportTarget ||
        entry.kind !== outboxKind
      )
        return;
      setQueued((current) => current.filter((queuedEntry) => queuedEntry.id !== entry.id));
    });
  }, [outboxKind, transportTarget, userId]);

  // What the outbox says about this conversation's messages of the person (a stale one is not).
  // Nothing is shown while nobody is signed in: the queue of another person is not ours.
  const pending: OutgoingMessage[] = useMemo(
    () =>
      userId
        ? [...queued].reverse().flatMap((entry) => {
            const outgoing = outgoingOf(entry);
            return outgoing ? [outgoing] : [];
          })
        : [],
    [queued, userId],
  );

  /**
   * Queues a message and drains the outbox, which sends it now if it can. Resolves as soon as the
   * message is queued, so the composer clears; the outcome lives in the bubble. Nothing is queued
   * before knowing who is signed in. A photo (TG-949) goes in the entry: it is uploaded when the
   * entry's turn comes, so a message with a photo also waits without connection.
   */
  const send = useCallback(
    async (text: string, image?: ChatImage) => {
      if (!me) return;
      const clientMessageId = Crypto.randomUUID();
      await enqueue(me.id, {
        kind: outboxKind,
        resourceKey: transportTarget,
        payload: {
          target: transportTarget,
          text,
          // Only what is needed to read the photo again; the web File is not storable.
          ...(image && { image: { uri: image.uri, name: image.name, type: image.type } }),
          client_message_id: clientMessageId,
        },
        idempotencyKey: clientMessageId,
      });
      void drain(me.id).catch(() => undefined);
    },
    [me, outboxKind, transportTarget],
  );

  /** The queued entry of the person with this clientMessageId, if it is still there. */
  const findQueued = useCallback(
    async (personId: string, clientMessageId: string) => {
      const entries = await listByResource(personId, transportTarget, outboxKind);
      return entries.find((entry) => entry.idempotencyKey === clientMessageId);
    },
    [outboxKind, transportTarget],
  );

  /** Sends a failed message again, with its own `clientMessageId` (the outbox keeps the same one). */
  const retry = useCallback(
    async (clientMessageId: string) => {
      if (!me) return;
      const entry = await findQueued(me.id, clientMessageId);
      if (entry) await retryEntry(me.id, entry.id);
    },
    [findQueued, me],
  );

  /** Drops a refused message from the bubbles and from the outbox. */
  const discard = useCallback(
    (clientMessageId: string) => {
      setQueued((current) => current.filter((entry) => entry.idempotencyKey !== clientMessageId));
      if (!me) return;
      void findQueued(me.id, clientMessageId)
        .then((entry) => (entry ? discardEntry(me.id, entry.id) : undefined))
        .catch(() => undefined);
    },
    [findQueued, me],
  );

  return { pending, send, retry, discard };
}
