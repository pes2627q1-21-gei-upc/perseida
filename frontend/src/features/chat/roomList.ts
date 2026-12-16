import type { DirectListEntry } from '../direct-chat/types';
import type { EventCategory } from '../events/api/getEvents';
import type { Outing } from '../outings/api/outings';
import type { ChatRoom, RoomKind } from './api/chat';
import type { AstronomicalEvent } from '../events/api/getEvents';

/** An event the user follows: the rooms of the chat list are theirs (TG-469). */
export type SubscribedEvent = AstronomicalEvent;

/**
 * One row of the chat list: the room of a subscribed event or of an outing the person takes
 * part in (TG-668), and what was said last in it. An event row has `eventId` and `category`; an
 * outing row has `outingId`, and a `title` of `null` while the outing is not known.
 */
export interface RoomListEntry {
  kind: RoomKind;
  eventId?: string;
  outingId?: string;
  title: string | null;
  startsAt: string;
  category?: EventCategory;
  /** Absent while the room does not exist yet or nobody has written in it. */
  /** `hidden`: moderation hid it, and its text is empty (TG-740). */
  lastMessage?: {
    authorName: string | null;
    text: string;
    sentAt: string;
    hidden?: boolean;
    /** It carries a photo (TG-949): with no text, the row says «Foto». */
    hasImage?: boolean;
  };
}

/** One row of the single list of chats (TG-865): a room or a private chat. */
export type ChatListEntry = RoomListEntry | DirectListEntry;

/** What identifies a row in the list: an event, an outing and a private chat may never share it. */
export function roomEntryId(entry: ChatListEntry): string {
  if (entry.kind === 'direct') return `direct:${entry.id}`;
  return `${entry.kind}:${entry.outingId ?? entry.eventId}`;
}

/** Where a row leads: the room of its event or of its outing, or the private chat. */
export function roomEntryPath(entry: ChatListEntry): string {
  if (entry.kind === 'direct') return `/chat/direct/${entry.id}`;
  return entry.kind === 'outing' ? `/chat/outing/${entry.outingId}` : `/chat/${entry.eventId}`;
}

/** Instants are compared as instants: ISO texts with different offsets do not sort as text. */
const instant = (iso: string) => new Date(iso).getTime();

/** Chats with messages first, newest message first; then the ones without, soonest start first. */
function compareEntries(a: ChatListEntry, b: ChatListEntry): number {
  if (a.lastMessage && b.lastMessage) {
    return instant(b.lastMessage.sentAt) - instant(a.lastMessage.sentAt);
  }
  if (a.lastMessage) return -1;
  if (b.lastMessage) return 1;
  return instant(a.startsAt) - instant(b.startsAt) || roomEntryId(a).localeCompare(roomEntryId(b));
}

/**
 * Crosses the events the person is subscribed to with the rooms of the chat (TG-469), and adds
 * the rooms of the outings she takes part in (TG-668). The subscriptions decide which events are
 * listed: a room of an event she is not subscribed to is left out, and a subscribed event
 * without a room yet still has its row. The server only sends the rooms of outings she is in, so
 * each of them is listed; `outings` only gives them a title and a start.
 */
export function buildRoomList(
  events: SubscribedEvent[],
  rooms: ChatRoom[],
  outings: Outing[] = [],
): RoomListEntry[] {
  const lastByEvent = new Map(
    rooms.filter((room) => room.kind === 'event').map((room) => [room.event_id, room.last_message]),
  );
  const outingsById = new Map(outings.map((outing) => [outing.id, outing]));
  const eventEntries = events.map((event): RoomListEntry => {
    const last = lastByEvent.get(event.id);
    return {
      kind: 'event',
      eventId: event.id,
      title: event.title,
      startsAt: event.starts_at,
      category: event.category,
      ...(last && { lastMessage: lastMessage(last) }),
    };
  });
  const outingEntries = rooms
    .filter((room) => room.kind === 'outing' && room.outing_id)
    .map((room): RoomListEntry => {
      const outing = outingsById.get(room.outing_id as string);
      return {
        kind: 'outing',
        outingId: room.outing_id as string,
        title: outing?.title ?? null,
        startsAt: outing?.starts_at ?? room.created_at,
        ...(room.last_message && { lastMessage: lastMessage(room.last_message) }),
      };
    });
  return [...eventEntries, ...outingEntries].sort(compareEntries);
}

/** The rooms and the private chats in a single list, in the same order as the rooms (TG-865). */
export function buildChatList(
  rooms: RoomListEntry[],
  conversations: DirectListEntry[],
): ChatListEntry[] {
  return [...rooms, ...conversations].sort(compareEntries);
}

function lastMessage(last: NonNullable<ChatRoom['last_message']>) {
  return {
    authorName: last.author.name,
    text: last.text,
    sentAt: last.sent_at,
    ...(last.hidden && { hidden: true }),
    ...(last.image_url && !last.hidden && { hasImage: true }),
  };
}
