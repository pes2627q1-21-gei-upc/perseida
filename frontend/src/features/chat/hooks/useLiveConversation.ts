import {
  type QueryKey,
  type UseInfiniteQueryResult,
  type UseQueryResult,
  useQueryClient,
} from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { AppError } from '../../../shared/errors';
import { subscribe as subscribeToOutbox } from '../../../shared/offline/outbox';
import type { SocketStatus } from '../../../shared/realtime';
import { isAccountBlocked } from '../../auth/accountBlocked';
import { useCurrentUser } from '../../auth/hooks/useCurrentUser';
import { clearSession } from '../../auth/session';
import type { ChatMessage, ChatRoom } from '../api/chat';
import {
  addMessage,
  type ChatHistoryData,
  flattenMessages,
  withModerationStatus,
  withVerdicts,
} from '../chatCache';
import { buildChatItems, type ChatListItem } from '../chatItems';
import { eventKeys } from '../../events/hooks/useEvents';
import { outingKeys } from '../../outings/hooks/useOutings';
import {
  isModerationStatus,
  type ModerationStatus,
  type ModerationStatusUpdate,
} from '../moderationStatus';
import { textOf, UNKNOWN_FAILURE } from '../queuedMessages';
import { chatKeys } from './useChat';
import type { ChatSocketHandlers, SentChatMessage } from './useChatSocket';
import { useQueuedMessages } from './useQueuedMessages';

/** Refused to join the live room or to write in it: the same as being taken out of it. */
const FORBIDDEN = 'FORBIDDEN';
/** The server does not count this connection in the room: it has to join it again. */
const NOT_SUBSCRIBED = 'NOT_SUBSCRIBED';

/**
 * Haptics are a bonus: missing on the web and on some devices, where they reject or throw. They
 * never get in the way of the message.
 */
async function haptic(play: () => Promise<void>) {
  try {
    await play();
  } catch {
    // No haptics on this platform (sync throw or rejection): never break a send.
  }
}

/** What the core needs from the live channel of a conversation, whatever carries it. */
export interface LiveTransport {
  status: SocketStatus;
  reconnect: () => void;
}

/**
 * The live channel of a conversation: a hook that listens (calling `handlers` for what arrives)
 * and returns how to reconnect. A new `joinAttempt` leaves and joins again. `target` is whatever
 * the transport listens to (`chat:<kind>:<id>` for the room of an event or an outing; the conversation
 * id for a private channel). It must be a stable function (a module-level hook), because the core
 * calls it on every render.
 */
export type UseLiveTransport = (
  handlers: ChatSocketHandlers,
  joinAttempt: number,
  target: string,
) => LiveTransport;

/** What a conversation needs from its consumer: where its data comes from and where it lives. */
export interface LiveConversationSource {
  /**
   * The room of the conversation, opened (an event's PUT...). A conversation without one (the
   * direct chat) leaves it out: its history is not gated by it and its messages carry
   * `transportTarget` as room id.
   */
  room?: Pick<
    UseQueryResult<ChatRoom, AppError>,
    'data' | 'error' | 'isPending' | 'isSuccess' | 'refetch'
  >;
  /** Its history, newest first; it waits for the room to be open. */
  history: UseInfiniteQueryResult<ChatHistoryData, AppError>;
  /** The key of `history` in the cache: what arrives live is added to it. */
  historyKey: QueryKey;
  /** The live channel: `useChatSocket` for an event's room, a private channel for a direct chat. */
  useTransport: UseLiveTransport;
  /** What `useTransport` listens to (e.g. `chat:<kind>:<id>`, a conversation id). */
  transportTarget: string;
  /**
   * The kind of outbox operation a message of this conversation is (TG-792): `chat.message` for a
   * room, `dm.message` for a direct conversation. Its executor sends it.
   */
  outboxKind: string;
  /**
   * The outing this room hangs from, if it is one (TG-668): being taken out means she is no
   * longer in it, so its room and history are forgotten and the outings are read again.
   */
  outingId?: string;
}

/**
 * A conversation, live (TG-469, TG-65): its history, the live room and what the person sends. A
 * message goes through the outbox (TG-792): it is a bubble that is `sending` until the server
 * confirms it, and a refused one stays `failed` with its reason. A message that did not go out
 * (no connection, a lost answer, a rate limit) is sent again by the outbox with the same
 * `clientMessageId`, so the server does not store it twice. A failed one can be retried or
 * discarded. Sending never rejects: the bubble is where the outcome lives. It waits to know who is
 * signed in, so a message of mine is always mine. Where the data comes from is up to the consumer
 * (an event's room, a direct conversation).
 */
export function useLiveConversation({
  room,
  history,
  historyKey,
  useTransport,
  transportTarget,
  outboxKind,
  outingId,
}: LiveConversationSource) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const currentUser = useCurrentUser();
  const me = currentUser.data;
  // Joining the live room was refused: without it nothing arrives, so the room shows the error.
  const [socketError, setSocketError] = useState<AppError | null>(null);
  const [revoked, setRevoked] = useState(false);
  // Each new attempt leaves the live room and joins it again (useChatSocket).
  const [joinAttempt, setJoinAttempt] = useState(0);
  // A NOT_SUBSCRIBED failure joins again by itself once, until a message goes through.
  const rejoinedBySend = useRef(false);
  // Several bubbles can be refused for the same blocked account: the session ends only once.
  const endingSession = useRef(false);

  const rejoin = useCallback(() => setJoinAttempt((attempt) => attempt + 1), []);

  // The history is caught up on every time the server acknowledges the join, the first one too:
  // that is when its subscription is active (ADR-0030), and what was published before it (while
  // the history was on its way, or while this client was out of the room) never arrives by the
  // socket. Asked for any earlier, the history could miss a message published in between. A
  // request on its way may have read the history before this join, so it is cancelled and starts
  // again (nothing is lost: it was not answered yet; a plain refetch would keep the first load
  // that is still on its way); one already answered is asked for once more. There is one per
  // join, so a connection that flaps makes no storm. A refetch keeps the loaded pages (TanStack
  // asks for each one again from the newest, so the list does not jump). What arrived live is in
  // the history by id.
  const { refetch: refetchHistory } = history;
  const roomOpen = room ? room.isSuccess : true;
  const onJoined = useCallback(() => {
    // Before the room is open there is no history yet: its first page comes after this join.
    if (!roomOpen) return;
    void queryClient.cancelQueries({ queryKey: historyKey }).then(() => refetchHistory());
  }, [historyKey, queryClient, refetchHistory, roomOpen]);

  // What arrives live (a message or the ack of an own one) is kept here too: a request of the
  // history may have read it before that message, and its answer replaces the cache, so it would
  // be lost. The room shows the history merged with what is kept (addMessage does not duplicate
  // by id and keeps the order), so no render lacks a message that already arrived and its key
  // does not change: it is not shown as new a second time.
  const [arrived, setArrived] = useState<ChatMessage[]>([]);
  // The last verdict that arrived for each message (TG-81): a request of the history that read
  // it before the verdict may answer after it and put it back to pending (withVerdicts).
  const [verdicts, setVerdicts] = useState<ReadonlyMap<string, ModerationStatus>>(() => new Map());
  const remember = useCallback((id: string, status: ModerationStatus) => {
    if (status === 'pending') return;
    setVerdicts((current) =>
      current.get(id) === status ? current : new Map(current).set(id, status),
    );
  }, []);
  // The socket is not typed (TG-81): a copy with a status the client does not know changes no
  // message that is already here and does not go into the history, where it would replace the copy
  // kept live once pruned. A new one is shown as approved, the only status that is broadcast.
  const addLive = useCallback(
    (message: ChatMessage) => {
      const known = isModerationStatus(message.moderation_status);
      if (known) {
        queryClient.setQueryData<ChatHistoryData>(historyKey, (cached) =>
          addMessage(cached, message),
        );
        remember(message.id, message.moderation_status);
      }
      setArrived((current) => {
        if (!current.some((kept) => kept.id === message.id)) {
          return [...current, known ? message : { ...message, moderation_status: 'approved' }];
        }
        return known
          ? withModerationStatus(current, message.id, message.moderation_status)
          : current;
      });
    },
    [historyKey, queryClient, remember],
  );
  // The verdict on a message of this conversation that is already here (TG-81); a post, or a
  // message it does not have, changes nothing.
  const onModerationStatus = useCallback(
    (update: ModerationStatusUpdate) => {
      if (update.content_type === 'post') return;
      remember(update.content_id, update.moderation_status);
      queryClient.setQueryData<ChatHistoryData>(historyKey, (cached) => {
        const known = flattenMessages(cached).find((message) => message.id === update.content_id);
        return known
          ? addMessage(cached, { ...known, moderation_status: update.moderation_status })
          : cached;
      });
      setArrived((current) =>
        withModerationStatus(current, update.content_id, update.moderation_status),
      );
    },
    [historyKey, queryClient, remember],
  );
  const merged = useMemo(
    () =>
      withVerdicts(
        arrived.reduce<ChatHistoryData | undefined>(
          (data, message) => addMessage(data, message),
          history.data,
        ),
        verdicts,
      ),
    [arrived, history.data, verdicts],
  );
  // What the history already has leaves what is kept, with nothing to see. Not while a request is
  // on its way: it may be one that read the history before the message. It is done while
  // rendering (React: «storing information from previous renders»), not in an effect, so there is
  // no render in between.
  const isFetchingHistory = history.isFetching;
  const [prunedAt, setPrunedAt] = useState<{ data: unknown; fetching: boolean }>();
  if (
    history.data &&
    (prunedAt?.data !== history.data || prunedAt.fetching !== isFetchingHistory)
  ) {
    setPrunedAt({ data: history.data, fetching: isFetchingHistory });
    if (!isFetchingHistory) {
      const stored = new Set(flattenMessages(history.data).map((message) => message.id));
      const remaining = arrived.filter((message) => !stored.has(message.id));
      if (remaining.length !== arrived.length) setArrived(remaining);
      // A verdict the history already has (or has moved on from) is no longer needed.
      const settled = flattenMessages(history.data).filter(
        (message) => verdicts.has(message.id) && message.moderation_status !== 'pending',
      );
      if (settled.length > 0) {
        const left = new Map(verdicts);
        for (const message of settled) left.delete(message.id);
        setVerdicts(left);
      }
    }
  }

  const takeOut = useCallback(() => {
    setRevoked(true);
    void queryClient.invalidateQueries({ queryKey: chatKeys.rooms });
    void queryClient.invalidateQueries({ queryKey: eventKeys.subscriptions() });
    if (outingId) {
      queryClient.removeQueries({ queryKey: chatKeys.room(outingId) });
      queryClient.removeQueries({ queryKey: chatKeys.messages(outingId) });
      void queryClient.invalidateQueries({ queryKey: outingKeys.all });
    }
  }, [outingId, queryClient]);

  const socket = useTransport(
    {
      onMessage: addLive,
      onRevoked: takeOut,
      onError: (error) => {
        if (error.code === FORBIDDEN) takeOut();
        else setSocketError(error);
      },
      onJoined,
      onModerationStatus,
    },
    joinAttempt,
    transportTarget,
  );

  const roomId = room?.data?.id ?? transportTarget;

  // The messages that wait in the outbox are bubbles of their own (TG-792): see useQueuedMessages.
  const { pending, send, retry, discard } = useQueuedMessages(transportTarget, outboxKind, me);

  /** A refused message, or one whose attempts ran out: what the core does about its reason. */
  const refused = useCallback(
    (code: string) => {
      void haptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error));
      if (code === NOT_SUBSCRIBED) {
        // Retrying works once the room is joined again: join it now, once.
        if (!rejoinedBySend.current) {
          rejoinedBySend.current = true;
          rejoin();
        }
        return;
      }
      if (code === FORBIDDEN) takeOut();
      if (isAccountBlocked(code) && !endingSession.current) {
        // The account was suspended or deleted: end the session, then tell why at /login,
        // even if wiping the session fails.
        endingSession.current = true;
        void clearSession(queryClient)
          .catch(() => undefined)
          .finally(() => router.replace({ pathname: '/login', params: { notice: code } }));
      }
    },
    [queryClient, rejoin, router, takeOut],
  );

  // The outbox tells this conversation what it sent and what it gave up on (TG-792): an entry of
  // another conversation or another kind is not ours. A sent message of this conversation is
  // shown too, even when another drain (the sync of the app) sent it.
  useEffect(() => {
    if (!me) return;
    return subscribeToOutbox((event) => {
      if (event.type !== 'sent' && event.type !== 'failed') return;
      const { entry } = event;
      if (
        entry.userId !== me.id ||
        entry.resourceKey !== transportTarget ||
        entry.kind !== outboxKind
      )
        return;
      if (event.type === 'failed') {
        refused(entry.errorCode ?? UNKNOWN_FAILURE);
        return;
      }
      const ack = event.ack as SentChatMessage;
      rejoinedBySend.current = false;
      addLive({
        id: ack.id,
        room_id: roomId,
        author: { id: me.id, name: me.display_name },
        text: textOf(entry),
        sent_at: ack.sent_at,
        hidden: false,
        // Pending when new; a retry of a stored one says where it is (TG-81).
        moderation_status: ack.moderation_status,
      });
      void haptic(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));
    });
  }, [addLive, me, outboxKind, refused, roomId, transportTarget]);

  /** Asks again for what failed: who is signed in, the room, the history and the live room. */
  const reload = useCallback(() => {
    if (socketError) rejoin();
    setSocketError(null);
    if (currentUser.isError) void currentUser.refetch();
    if (room) void room.refetch().then(() => history.refetch());
    else void history.refetch();
  }, [currentUser, history, rejoin, room, socketError]);

  const { hasNextPage, isFetchingNextPage, fetchNextPage } = history;
  const loadOlder = useCallback(() => {
    // Also without a re-render in between (two scroll ends in a row), a page on its way is kept,
    // not cancelled and asked for again.
    if (hasNextPage && !isFetchingNextPage) void fetchNextPage({ cancelRefetch: false });
  }, [fetchNextPage, hasNextPage, isFetchingNextPage]);

  const myUserId = me?.id ?? '';
  const items: ChatListItem[] = useMemo(
    () => buildChatItems({ messages: flattenMessages(merged), myUserId, pending }),
    [merged, myUserId, pending],
  );

  // A failed older page or a failed refetch keeps the history on screen: only what stops the
  // room from opening is an error of the room.
  const error =
    (me ? null : currentUser.error) ??
    (room && !room.data ? room.error : null) ??
    (history.data ? null : history.error) ??
    socketError;

  return {
    items,
    isLoading: !error && (currentUser.isPending || room?.isPending || history.isPending),
    error,
    revoked,
    status: socket.status,
    reconnect: socket.reconnect,
    send,
    retry,
    discard,
    dataUpdatedAt: history.dataUpdatedAt,
    hasMore: hasNextPage,
    isFetchingMore: isFetchingNextPage,
    loadOlder,
    reload,
  };
}
