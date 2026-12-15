import { noticeRoute } from './noticePayload';

// TG-864 (task TG-892): the `data` of each push, as the backend sends it, and where it leads.
const USER_ID = '01a19288-a3f6-7576-a37b-8926ca81b8aa';
const EVENT_ID = '01a19288-a3f6-7576-a37b-8926ca81b8fe';

describe('noticeRoute (TG-892)', () => {
  it.each([
    [
      'a new follower to their profile',
      { type: 'new_follower', user_id: USER_ID },
      { pathname: '/users/[id]', params: { id: USER_ID } },
    ],
    [
      'a vote to the event, where the photos are',
      { type: 'photo_vote', event_id: EVENT_ID },
      { pathname: '/map', params: { eventId: EVENT_ID } },
    ],
    [
      'the picture of the day to its screen',
      { type: 'daily_image', date: '2026-12-14' },
      { pathname: '/apod' },
    ],
    [
      'an event reminder to the event, as before',
      { type: 'event_reminder', event_id: EVENT_ID, category: 'launch', lead_time: '1h' },
      { pathname: '/map', params: { eventId: EVENT_ID } },
    ],
  ])('leads %s', (_name, data, route) => {
    expect(noticeRoute(data)).toEqual(route);
  });

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['a string', 'new_follower'],
    ['a list', [{ type: 'daily_image' }]],
    ['no type', { user_id: USER_ID }],
    ['another type', { type: 'chat_message', user_id: USER_ID }],
    ['a follower without id', { type: 'new_follower' }],
    ['a follower with an empty id', { type: 'new_follower', user_id: '' }],
    ['a follower with a number as id', { type: 'new_follower', user_id: 7 }],
    ['a vote without event', { type: 'photo_vote' }],
    ['a vote with an empty event', { type: 'photo_vote', event_id: '' }],
  ])('leads nowhere with %s', (_name, data) => {
    expect(noticeRoute(data)).toBeNull();
  });
});
