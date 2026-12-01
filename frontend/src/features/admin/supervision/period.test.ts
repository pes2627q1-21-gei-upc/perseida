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

  it('counts the days in UTC, also across the end of the year', () => {
    expect(periodRange('past30', NOW)).toEqual({
      startsFrom: '2026-12-01',
      startsTo: '2026-12-31',
    });
    expect(periodRange('next30', NOW)).toEqual({
      startsFrom: '2026-12-31',
      startsTo: '2027-01-30',
    });
    expect(periodRange('next90', NOW)).toEqual({
      startsFrom: '2026-12-31',
      startsTo: '2027-03-31',
    });
  });
});
