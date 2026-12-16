// Dates of a supervised event, always in UTC (TG-79 criteri 2).
const MINUTES: Intl.DateTimeFormatOptions = {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'UTC',
};
const SECONDS: Intl.DateTimeFormatOptions = { ...MINUTES, timeStyle: 'medium' };

/**
 * «start – end UTC», or a single date when the event is instant. The instants are
 * compared, not the text: a range inside one minute shows the seconds so that its
 * end is not lost (review of PR #199).
 */
export function formatEventDates(startsAt: string, endsAt: string, locale: string): string {
  const start = new Date(startsAt);
  const end = new Date(endsAt);
  const minutes = new Intl.DateTimeFormat(locale, MINUTES);
  if (start.getTime() === end.getTime()) {
    return `${minutes.format(start)} UTC`;
  }
  const format =
    minutes.format(start) === minutes.format(end)
      ? new Intl.DateTimeFormat(locale, SECONDS)
      : minutes;
  return `${format.format(start)} – ${format.format(end)} UTC`;
}
