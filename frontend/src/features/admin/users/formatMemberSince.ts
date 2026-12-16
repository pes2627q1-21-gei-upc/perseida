/** Sign-up date in the language of the app. UTC, so the day never depends on the device. */
export function formatMemberSince(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(
    new Date(iso),
  );
}
