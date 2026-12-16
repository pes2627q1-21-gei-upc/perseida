import {
  DASH,
  formatDate,
  formatDateTime,
  formatDeclination,
  formatDecimal,
  formatDuration,
  formatInteger,
  formatPercent,
  formatPeriod,
  orDash,
} from './formatters';

// Intl separates a number from its % with a no-break space in ca and es.
const plain = (text: string) => text.replace(/\p{Zs}/gu, ' ');

describe('formatInteger', () => {
  it.each([
    ['ca', '384.400'],
    ['es', '384.400'],
    ['en', '384,400'],
  ])('groups thousands the way %s does', (locale, expected) => {
    expect(formatInteger(384400, locale)).toBe(expected);
  });

  it('rounds to whole numbers and keeps zero', () => {
    expect(formatInteger(15.6, 'en')).toBe('16');
    expect(formatInteger(0, 'en')).toBe('0');
  });
});

describe('formatDecimal', () => {
  it.each([
    ['ca', '32,9'],
    ['es', '32,9'],
    ['en', '32.9'],
  ])('uses the decimal separator of %s', (locale, expected) => {
    expect(formatDecimal(32.94, locale, 1)).toBe(expected);
  });

  it('pads with zeros up to the digits asked for', () => {
    expect(formatDecimal(1, 'en', 3)).toBe('1.000');
  });

  it('keeps zero', () => {
    expect(formatDecimal(0, 'en', 1)).toBe('0.0');
  });
});

describe('formatDeclination', () => {
  it('shows the sign of a positive declination', () => {
    expect(formatDeclination(12.34, 'en')).toBe('+12.3');
  });

  it('shows the sign of a negative declination', () => {
    expect(formatDeclination(-12.34, 'ca')).toBe('-12,3');
  });

  it('shows no sign on zero', () => {
    expect(formatDeclination(0, 'en')).toBe('0.0');
  });
});

describe('formatPercent', () => {
  it.each([
    ['ca', '98 %'],
    ['es', '98 %'],
    ['en', '98%'],
  ])('writes a percentage the way %s does', (locale, expected) => {
    expect(plain(formatPercent(98, locale))).toBe(expected);
  });

  it('rounds to whole percents and keeps zero and 100', () => {
    expect(plain(formatPercent(45.6, 'en'))).toBe('46%');
    expect(plain(formatPercent(0, 'en'))).toBe('0%');
    expect(plain(formatPercent(100, 'en'))).toBe('100%');
  });
});

describe('formatDuration', () => {
  it('writes hours, minutes and seconds', () => {
    expect(formatDuration(4789)).toBe('1 h 19 min 49 s');
  });

  it('leaves out the units that are zero', () => {
    expect(formatDuration(3600)).toBe('1 h');
    expect(formatDuration(120)).toBe('2 min');
    expect(formatDuration(59)).toBe('59 s');
  });

  it('rounds the seconds', () => {
    expect(formatDuration(108.5)).toBe('1 min 49 s');
  });

  it('writes zero seconds for a zero duration', () => {
    expect(formatDuration(0)).toBe('0 s');
  });
});

describe('formatDate', () => {
  it.each([
    ['ca', '17 de nov. 2026'],
    ['es', '17 nov 2026'],
    ['en', 'Nov 17, 2026'],
  ])('writes the day of %s without moving it with the time zone', (locale, expected) => {
    expect(formatDate('2026-11-17', locale)).toBe(expected);
  });
});

describe('formatDateTime', () => {
  it('writes the date and the time with seconds in the time zone asked for', () => {
    expect(plain(formatDateTime('2026-08-12T18:30:11Z', 'en', 'UTC'))).toBe(
      'Aug 12, 2026, 6:30:11 PM',
    );
    expect(formatDateTime('2026-08-12T18:30:11Z', 'es', 'Europe/Madrid')).toBe(
      '12 ago 2026, 20:30:11',
    );
  });
});

describe('formatPeriod', () => {
  it('writes both ends of the period', () => {
    expect(formatPeriod({ start: '2026-11-06', end: '2026-11-30' }, 'en')).toBe(
      'Nov 6, 2026 – Nov 30, 2026',
    );
  });
});

describe('orDash', () => {
  it('formats a value', () => {
    expect(orDash(5, (value) => `<${value}>`)).toBe('<5>');
  });

  it('keeps zero as a value', () => {
    expect(orDash(0, (value) => `<${value}>`)).toBe('<0>');
  });

  it.each([null, undefined, Number.NaN])('shows an em dash for %s', (value) => {
    expect(orDash(value, String)).toBe(DASH);
  });

  it('is an em dash', () => {
    expect(DASH).toBe('—');
  });
});
