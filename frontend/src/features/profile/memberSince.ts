/**
 * The sign-up date in long format, in the language of the app. Intl throws RangeError on an
 * invalid date: then it is empty, so the line is left out and not the whole screen.
 */
export function memberSinceDate(createdAt: string, language: string): string {
  const date = new Date(createdAt);
  return Number.isNaN(date.getTime())
    ? ''
    : new Intl.DateTimeFormat(language, { dateStyle: 'long' }).format(date);
}
