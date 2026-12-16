import { onlineManager } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { useConnectivity } from '../../shared/offline/useConnectivity';
import { listWaiting, subscribe as subscribeToOutbox } from '../../shared/offline/outbox';
import { releaseSocket, retainSocket, subscribe } from '../../shared/realtime/socketClient';
import { socketAuth } from '../auth/socketAuth';

const CHAT_KINDS = ['chat.message', 'dm.message'];

/** What the socket has to hold for the messages that wait: whether it is open, and their rooms. */
interface Waiting {
  any: boolean;
  rooms: string[];
}
const NOTHING: Waiting = { any: false, rooms: [] };

/**
 * The chat messages go out through the socket, which a chat screen holds open. A message written
 * without connection waits in the outbox: this keeps the socket open (and joins the rooms of those
 * messages) while one waits, so it goes out when the connection is back or the app opens, also if
 * no chat screen is open (TG-66, criteri 3). Without a session (undefined) it does nothing.
 */
export function useQueuedChatSocket(userId: string | undefined): void {
  const connectivity = useConnectivity();
  const [read, setRead] = useState<Waiting>(NOTHING);
  const waiting = userId ? read : NOTHING;

  useEffect(() => {
    if (!userId) return;
    let active = true;
    let latest = 0;
    const load = () => {
      const current = ++latest;
      listWaiting(userId, CHAT_KINDS)
        .then((entries) => {
          if (!active || current !== latest) return;
          const rooms = entries
            .filter(({ kind }) => kind === 'chat.message')
            .map(({ payload }) => payload.target)
            .filter((target): target is string => typeof target === 'string');
          setRead({
            any: entries.length > 0,
            rooms: [...new Set(rooms)].sort((a, b) => a.localeCompare(b)),
          });
        })
        .catch(() => undefined);
    };
    load();
    const unsubscribe = subscribeToOutbox(load);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [userId]);

  const open = waiting.any && connectivity === 'online' && onlineManager.isOnline();
  const rooms = waiting.rooms.join(',');

  useEffect(() => {
    if (!open) return;
    retainSocket(socketAuth);
    return releaseSocket;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    // The server only takes a message for a room that was joined: the frames are not read here.
    const leave = rooms
      .split(',')
      .filter(Boolean)
      .map((room) => subscribe(room, () => undefined));
    return () => leave.forEach((leaveRoom) => leaveRoom());
  }, [open, rooms]);
}
