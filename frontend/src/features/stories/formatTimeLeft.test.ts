import i18n from '../../shared/i18n';
import { formatTimeLeft } from './formatTimeLeft';

const EXPIRES = '2026-12-09T12:00:00Z';

/** The moment `minutes` before the story expires. */
function before(minutes: number) {
  return Date.parse(EXPIRES) - minutes * 60_000;
}

describe('formatTimeLeft (TG-68 criterion 10)', () => {
  const t = i18n.getFixedT('ca');

  it.each([
    [24 * 60, 'Queden 24 h'],
    // Whole hours only, never more than what is left.
    [5 * 60 + 59, 'Queden 5 h'],
    [2 * 60, 'Queden 2 h'],
    [119, 'Queda 1 h'],
    [60, 'Queda 1 h'],
    [59, 'Queden 59 min'],
    [2, 'Queden 2 min'],
    [1, 'Queda 1 min'],
    // The last seconds still count as one minute: never «0 min».
    [0.5, 'Queda 1 min'],
    [0, 'Queda 1 min'],
    [-5, 'Queda 1 min'],
  ])('with %s minutes left says «%s»', (minutes, expected) => {
    expect(formatTimeLeft(EXPIRES, before(minutes), t)).toBe(expected);
  });

  it('rounds the minutes up', () => {
    expect(formatTimeLeft(EXPIRES, before(2.5), t)).toBe('Queden 3 min');
  });

  it.each([
    ['es', 'Queda 1 h', 'Quedan 3 h', 'Queda 1 min', 'Quedan 3 min'],
    ['en', '1 h left', '3 h left', '1 min left', '3 min left'],
  ])('speaks %s', (language, hour, hours, minute, minutes) => {
    const other = i18n.getFixedT(language);

    expect(formatTimeLeft(EXPIRES, before(60), other)).toBe(hour);
    expect(formatTimeLeft(EXPIRES, before(180), other)).toBe(hours);
    expect(formatTimeLeft(EXPIRES, before(1), other)).toBe(minute);
    expect(formatTimeLeft(EXPIRES, before(3), other)).toBe(minutes);
  });
});
