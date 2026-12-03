import type { EventQuery } from './api/supervision';

/** Ready-made date ranges of the list of events (TG-79 criteri 2). */
export const PERIODS = ['all', 'past30', 'next30', 'next90'] as const;
export type Period = (typeof PERIODS)[number];

function utcDay(date: Date, plusDays: number): string {
  const day = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + plusDays),
  );
  return day.toISOString().slice(0, 10);
}

/**
 * The start days (UTC, both included) of `period`, counted from `now`. «30 days» is today and 29
 * more, like «last 30 days» of the metrics: the same name means the same span.
 */
export function periodRange(
  period: Period,
  now: Date = new Date(),
): Pick<EventQuery, 'startsFrom' | 'startsTo'> {
  switch (period) {
    case 'past30':
      return { startsFrom: utcDay(now, -29), startsTo: utcDay(now, 0) };
    case 'next30':
      return { startsFrom: utcDay(now, 0), startsTo: utcDay(now, 29) };
    case 'next90':
      return { startsFrom: utcDay(now, 0), startsTo: utcDay(now, 89) };
    default:
      return {};
  }
}
