import {
  makeMessage,
  makeOutingRoom,
  makeRoom,
  makeSubscribedEvent,
} from '../../../__mocks__/chat';
import { myOuting, otherOuting } from '../../../__mocks__/outings';
import type { ChatRoom } from './api/chat';
import type { SubscribedEvent } from './roomList';
import { buildChatList, buildRoomList, roomEntryId, roomEntryPath } from './roomList';
import type { DirectListEntry } from '../direct-chat/types';

// The mocks are plain objects with the shape of the API; the types are the contract.
const event = (n: number, overrides: Record<string, unknown> = {}) =>
  makeSubscribedEvent(n, overrides) as SubscribedEvent;
const room = (eventId: string, lastMessage: unknown = null, id = `room-${eventId}`) =>
  makeRoom({ id, event_id: eventId, last_message: lastMessage }) as ChatRoom;
const message = (n: number, sentAt: string, overrides: Record<string, unknown> = {}) =>
  makeMessage(n, { sent_at: sentAt, ...overrides });

describe('buildRoomList (TG-469)', () => {
  it('TG-740 marks a last message hidden by moderation', () => {
    const e = event(1);
    const hidden = message(1, '2026-11-18T09:30:00Z', { text: '', hidden: true });

    const [entry] = buildRoomList([e], [room(e.id, hidden)]);

    expect(entry?.lastMessage).toEqual({
      authorName: 'Laia',
      text: '',
      sentAt: '2026-11-18T09:30:00Z',
      hidden: true,
    });
  });

  it('returns nothing when there are no subscriptions', () => {
    expect(buildRoomList([], [])).toEqual([]);
  });

  it('crosses each subscribed event with the room of that event', () => {
    const e = event(1, { category: 'launch', starts_at: '2026-12-05T10:00:00Z' });
    const r = room(e.id, message(1, '2026-11-18T09:30:00Z', { text: 'Hola!' }));

    const [entry, ...rest] = buildRoomList([e], [r]);

    expect(rest).toEqual([]);
    expect(entry).toEqual({
      kind: 'event',
      eventId: e.id,
      title: e.title,
      startsAt: '2026-12-05T10:00:00Z',
      category: 'launch',
      lastMessage: { authorName: 'Laia', text: 'Hola!', sentAt: '2026-11-18T09:30:00Z' },
    });
  });

  it('keeps an event whose room does not exist yet, without a last message', () => {
    const e = event(1);

    const [entry] = buildRoomList([e], []);

    expect(entry).toMatchObject({ eventId: e.id, title: e.title });
    expect(entry?.lastMessage).toBeUndefined();
  });

  it('keeps an event whose room has no messages yet, without a last message', () => {
    const e = event(1);

    const [entry] = buildRoomList([e], [room(e.id, null)]);

    expect(entry?.eventId).toBe(e.id);
    expect(entry?.lastMessage).toBeUndefined();
  });

  it('drops the rooms of events the user is not subscribed to', () => {
    const subscribed = event(1);
    const other = event(2);

    const list = buildRoomList(
      [subscribed],
      [room(other.id, message(1, '2026-11-18T09:30:00Z')), room(subscribed.id)],
    );

    expect(list.map((entry) => entry.eventId)).toEqual([subscribed.id]);
  });

  it('keeps a null author name as null', () => {
    const e = event(1);
    const r = room(e.id, message(1, '2026-11-18T09:30:00Z', { author: { id: 'a', name: null } }));

    const [entry] = buildRoomList([e], [r]);

    expect(entry?.lastMessage?.authorName).toBeNull();
  });

  it('sorts by the last message, newest first', () => {
    const [a, b, c] = [event(1), event(2), event(3)] as [
      SubscribedEvent,
      SubscribedEvent,
      SubscribedEvent,
    ];

    const list = buildRoomList(
      [a, b, c],
      [
        room(a.id, message(1, '2026-11-17T10:00:00Z')),
        room(b.id, message(2, '2026-11-19T10:00:00Z')),
        room(c.id, message(3, '2026-11-18T10:00:00Z')),
      ],
    );

    expect(list.map((entry) => entry.eventId)).toEqual([b.id, c.id, a.id]);
  });

  it('compares the instants of the messages, not their text', () => {
    const [a, b] = [event(1), event(2)] as [SubscribedEvent, SubscribedEvent];

    const list = buildRoomList(
      [a, b],
      [
        // Compared as text 12:00+02:00 would be newer; as an instant it is 10:00Z, older than 10:30Z.
        room(a.id, message(1, '2026-11-18T12:00:00+02:00')),
        room(b.id, message(2, '2026-11-18T10:30:00Z')),
      ],
    );

    expect(list.map((entry) => entry.eventId)).toEqual([b.id, a.id]);
  });

  it('puts the rooms without messages after the ones with messages, by event start and then id', () => {
    const withMessage = event(9, { starts_at: '2027-01-01T00:00:00Z' });
    const late = event(1, { starts_at: '2026-12-20T00:00:00Z' });
    const early = event(5, { starts_at: '2026-12-02T00:00:00Z' });
    const tieB = event(3, { starts_at: '2026-12-10T00:00:00Z' });
    const tieA = event(2, { starts_at: '2026-12-10T00:00:00Z' });

    const list = buildRoomList(
      [late, tieB, early, withMessage, tieA],
      [room(withMessage.id, message(1, '2026-11-18T10:00:00Z')), room(early.id)],
    );

    expect(list.map((entry) => entry.eventId)).toEqual([
      withMessage.id,
      early.id,
      tieA.id,
      tieB.id,
      late.id,
    ]);
  });

  it('compares the event starts as instants, not as text', () => {
    const first = event(2, { starts_at: '2026-12-10T12:00:00+02:00' }); // 10:00Z
    const second = event(1, { starts_at: '2026-12-10T10:30:00Z' });

    const list = buildRoomList([second, first], []);

    expect(list.map((entry) => entry.eventId)).toEqual([first.id, second.id]);
  });
});

const outingRoom = (outingId: string, lastMessage: unknown = null) =>
  makeOutingRoom({
    id: `room-${outingId}`,
    outing_id: outingId,
    last_message: lastMessage,
  }) as ChatRoom;

describe('buildRoomList, the rooms of outings (TG-668)', () => {
  it('lists the room of an outing with its title and start, next to the events', () => {
    const e = event(1, { starts_at: '2026-12-05T10:00:00Z' });
    const last = message(1, '2026-11-18T09:30:00Z', { text: 'Ens veiem a les 8' });

    const list = buildRoomList([e], [room(e.id), outingRoom(myOuting.id, last)], [
      myOuting,
    ] as never);

    expect(list).toHaveLength(2);
    expect(list[0]).toEqual({
      kind: 'outing',
      outingId: myOuting.id,
      title: myOuting.title,
      startsAt: myOuting.starts_at,
      lastMessage: {
        authorName: 'Laia',
        text: 'Ens veiem a les 8',
        sentAt: '2026-11-18T09:30:00Z',
      },
    });
    expect(list[1]).toMatchObject({ kind: 'event', eventId: e.id });
  });

  it('has no title for an outing it does not know, and starts at the creation of the room', () => {
    const [entry] = buildRoomList([], [outingRoom(otherOuting.id)], []);

    expect(entry).toEqual({
      kind: 'outing',
      outingId: otherOuting.id,
      title: null,
      startsAt: '2026-11-17T09:00:00Z',
    });
  });

  it('does not need the outings to be given', () => {
    expect(buildRoomList([], [outingRoom(myOuting.id)])).toHaveLength(1);
  });

  it('keeps an outing room whose event the person is not subscribed to', () => {
    const list = buildRoomList([], [outingRoom(myOuting.id)], [myOuting] as never);

    expect(list.map((entry) => entry.outingId)).toEqual([myOuting.id]);
  });

  it('does not mix the room of an outing with the room of an event with the same id', () => {
    const e = event(1);

    const list = buildRoomList(
      [e],
      [outingRoom(e.id, message(1, '2026-11-18T09:30:00Z')), room(e.id)],
    );

    const eventEntry = list.find((entry) => entry.kind === 'event');
    expect(eventEntry?.lastMessage).toBeUndefined();
  });

  it('sorts the outings with the events by their last message', () => {
    const e = event(1);

    const list = buildRoomList(
      [e],
      [
        room(e.id, message(1, '2026-11-17T10:00:00Z')),
        outingRoom(myOuting.id, message(2, '2026-11-19T10:00:00Z')),
      ],
      [myOuting] as never,
    );

    expect(list.map((entry) => entry.kind)).toEqual(['outing', 'event']);
  });

  it('puts an outing without messages by its start among the events without messages', () => {
    const early = event(1, { starts_at: '2099-08-10T00:00:00Z' });
    const late = event(2, { starts_at: '2099-08-14T00:00:00Z' });

    const list = buildRoomList(
      [late, early],
      [outingRoom(myOuting.id)], // starts 2099-08-12
      [myOuting] as never,
    );

    expect(list.map((entry) => entry.eventId ?? entry.outingId)).toEqual([
      early.id,
      myOuting.id,
      late.id,
    ]);
  });
});

describe('roomEntryId and roomEntryPath (TG-668)', () => {
  it('identify an event row and open its room', () => {
    const [entry] = buildRoomList([event(1)], []);

    expect(roomEntryId(entry!)).toBe(`event:${entry!.eventId}`);
    expect(roomEntryPath(entry!)).toBe(`/chat/${entry!.eventId}`);
  });

  it('identify an outing row and open its room', () => {
    const [entry] = buildRoomList([], [outingRoom(myOuting.id)]);

    expect(roomEntryId(entry!)).toBe(`outing:${myOuting.id}`);
    expect(roomEntryPath(entry!)).toBe(`/chat/outing/${myOuting.id}`);
  });
});

describe('buildChatList (TG-865)', () => {
  const direct = (id: string, overrides: Partial<DirectListEntry> = {}): DirectListEntry => ({
    kind: 'direct',
    id,
    otherUser: { id: `user-${id}`, displayName: id },
    startsAt: '2026-11-01T10:00:00Z',
    unreadCount: 0,
    blockedByMe: false,
    ...overrides,
  });
  const said = (sentAt: string) => ({ preview: 'Hola', sentAt, fromMe: false });

  it('mixes private and group chats by their last message, the silent ones at the end', () => {
    const [a, b, silent] = [event(1), event(2), event(3, { starts_at: '2026-12-20T00:00:00Z' })];
    const rooms = buildRoomList(
      [a, b, silent],
      [
        room(a.id, message(1, '2026-11-19T10:00:00Z')),
        room(b.id, message(2, '2026-11-17T10:00:00Z')),
      ],
    );

    const list = buildChatList(rooms, [
      direct('new'),
      direct('laia', { lastMessage: said('2026-11-18T10:00:00Z') }),
    ]);

    expect(list.map(roomEntryId)).toEqual([
      `event:${a.id}`,
      'direct:laia',
      `event:${b.id}`,
      'direct:new',
      `event:${silent.id}`,
    ]);
  });

  it('leads a private chat to its conversation', () => {
    expect(roomEntryPath(direct('c-1'))).toBe('/chat/direct/c-1');
  });
});
