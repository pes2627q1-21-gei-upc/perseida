import { formatEventDates } from './eventDates';

// Catalan formats the time as «21:00» at minute precision and «21:00:05» with seconds.
const LOCALE = 'ca';

describe('formatEventDates (TG-79 criteri 2)', () => {
  it('shows one date for an instant event (same start and end)', () => {
    const dates = formatEventDates('2026-12-20T10:00:00Z', '2026-12-20T10:00:00Z', LOCALE);

    expect(dates).not.toContain(' – ');
    expect(dates).toMatch(/10:00 UTC$/);
  });

  it('compares the instants, not the text: the same instant written two ways is one date', () => {
    const dates = formatEventDates('2026-12-20T10:00:00Z', '2026-12-20T11:00:00+01:00', LOCALE);

    expect(dates).not.toContain(' – ');
  });

  it('shows the range at minute precision when the minutes differ', () => {
    const dates = formatEventDates('2026-12-13T21:00:00Z', '2026-12-14T22:30:00Z', LOCALE);

    expect(dates).toMatch(/21:00 – .+22:30 UTC$/);
    expect(dates).not.toMatch(/\d:\d\d:\d\d/);
  });

  it('keeps the range with the seconds when it falls inside the same minute (review PR #199)', () => {
    const dates = formatEventDates('2026-11-20T21:00:05Z', '2026-11-20T21:00:45Z', LOCALE);

    expect(dates).toMatch(/21:00:05 – .+21:00:45 UTC$/);
  });

  it('keeps a range shorter than a second as a range', () => {
    const dates = formatEventDates('2026-11-20T21:00:05.100Z', '2026-11-20T21:00:05.900Z', LOCALE);

    expect(dates).toContain(' – ');
  });

  it('reads the dates in UTC, not in the zone of the device', () => {
    // 23:30 UTC on the 31st is already the 1st in Madrid.
    const dates = formatEventDates('2026-12-31T23:30:00Z', '2026-12-31T23:45:00Z', LOCALE);

    expect(dates).toMatch(/31 .+23:30 – 31 .+23:45 UTC$/);
  });
});
