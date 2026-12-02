import { PERIODS, periodRange } from './period';

// 23:30 in Madrid on 31 December is still the 31st in UTC: days are counted in UTC.
const NOW = new Date('2026-12-31T22:30:00Z');

describe('periodRange (TG-79 criteri 2)', () => {
  it('has the four periods of the filter, «all» first', () => {
    expect(PERIODS).toEqual(['all', 'past30', 'next30', 'next90']);
  });

  it('«all» has no dates', () => {
    expect(periodRange('all', NOW)).toEqual({});
  });

  it('counts whole UTC days with today included, like the metrics, across the year end', () => {
    // «30 days» is today and 29 more, the same as «last 30 days» of the metrics (PR #199).
    expect(periodRange('past30', NOW)).toEqual({
      startsFrom: '2026-12-02',
      startsTo: '2026-12-31',
    });
    expect(periodRange('next30', NOW)).toEqual({
      startsFrom: '2026-12-31',
      startsTo: '2027-01-29',
    });
    expect(periodRange('next90', NOW)).toEqual({
      startsFrom: '2026-12-31',
      startsTo: '2027-03-30',
    });
  });
});
