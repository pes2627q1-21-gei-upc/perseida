import { parseReminderPayload } from './reminderPayload';

// TG-75 (task TG-776): the data of an event-reminder push, as the backend sends it.
const VALID = {
  type: 'event_reminder',
  event_id: '01a19288-a3f6-7576-a37b-8926ca81b8fe',
  category: 'launch',
  lead_time: '1h',
};

describe('parseReminderPayload (TG-75)', () => {
  it('reads the event id of a reminder', () => {
    expect(parseReminderPayload(VALID)).toEqual({ eventId: VALID.event_id });
  });

  it('does not require a UUID: any non-empty string is an id', () => {
    expect(parseReminderPayload({ type: 'event_reminder', event_id: 'abc' })).toEqual({
      eventId: 'abc',
    });
  });

  it('ignores the extra fields', () => {
    expect(parseReminderPayload({ ...VALID, extra: 1 })).toEqual({ eventId: VALID.event_id });
  });

  it.each([
    ['another type (chat)', { type: 'chat_message', event_id: 'abc' }],
    ['no type', { event_id: 'abc' }],
    ['type of the wrong kind', { type: 1, event_id: 'abc' }],
    ['type in another case', { type: 'EVENT_REMINDER', event_id: 'abc' }],
    ['no event id', { type: 'event_reminder' }],
    ['an empty event id', { type: 'event_reminder', event_id: '' }],
    ['an event id of the wrong kind', { type: 'event_reminder', event_id: 42 }],
    ['a null event id', { type: 'event_reminder', event_id: null }],
  ])('is null with %s', (_name, data) => {
    expect(parseReminderPayload(data)).toBeNull();
  });

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['a string', 'event_reminder'],
    ['a number', 7],
    ['an array', [VALID]],
  ])('is null when the data is %s', (_name, data) => {
    expect(parseReminderPayload(data)).toBeNull();
  });
});
