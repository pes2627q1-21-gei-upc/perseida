// Texts of the technical sheet of an event (TG-55). Numbers and dates follow the language of the
// app (`locale`); units are not formatted with `Intl` (`style: 'unit'` lacks arcmin and km/s).

/** What a card shows when the source gives no value. */
export const DASH = '—';

export function formatInteger(value: number, locale: string) {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(value);
}

export function formatDecimal(value: number, locale: string, digits: number) {
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

/** Declination in degrees, with its sign (none on zero). */
export function formatDeclination(degrees: number, locale: string) {
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
    signDisplay: 'exceptZero',
  }).format(degrees);
}

/** A percentage from 0 to 100, in whole numbers: «98 %» in ca and es, «98%» in en. */
export function formatPercent(percent: number, locale: string) {
  return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }).format(
    percent / 100,
  );
}

/** Seconds as «1 h 19 min 49 s», without the units that are zero. The units are the same in ca, es and en. */
export function formatDuration(seconds: number) {
  const total = Math.round(seconds);
  const parts = [
    [Math.floor(total / 3600), 'h'],
    [Math.floor((total % 3600) / 60), 'min'],
    [total % 60, 's'],
  ] as const;
  const shown = parts.filter(([amount]) => amount > 0).map(([amount, unit]) => `${amount} ${unit}`);
  return shown.length > 0 ? shown.join(' ') : '0 s';
}

/** A day (ISO 8601, UTC) in the language of the app, in UTC so the time zone does not move it. */
export function formatDate(iso: string, locale: string) {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(
    new Date(iso),
  );
}

/** A date and time with seconds, in the time zone of the device. `timeZone` is only for tests. */
export function formatDateTime(iso: string, locale: string, timeZone?: string) {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'medium',
    timeZone,
  }).format(new Date(iso));
}

export function formatPeriod(period: { start: string; end: string }, locale: string) {
  return `${formatDate(period.start, locale)} – ${formatDate(period.end, locale)}`;
}

/** The value formatted, or a dash when it is missing. Zero is a value. */
export function orDash<T>(value: T | null | undefined, format: (value: T) => string) {
  return value === null || value === undefined || Number.isNaN(value) ? DASH : format(value);
}
