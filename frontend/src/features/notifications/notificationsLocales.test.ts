import ca from '../../../locales/ca.json';
import en from '../../../locales/en.json';
import es from '../../../locales/es.json';

// TG-74 (task TG-677): the texts of the notification preferences screen, in the three languages.
const locales = { ca, es, en };

const KEYS = [
  'title',
  'categoriesTitle',
  'categories.lunar',
  'categories.solar',
  'categories.meteor_shower',
  'categories.launch',
  'leadTimesTitle',
  'leadTimes.1h',
  'leadTimes.1d',
  'leadTimes.7d',
  'noCategoriesHint',
  'noLeadTimesHint',
  'save',
  'saving',
  'saved',
  'loadingLabel',
  'retry',
  'retryHint',
  'profileButton',
  'proximity.title',
  'proximity.useLocation',
  'proximity.saved',
  'proximity.clear',
  'proximity.radiusLabel',
  'proximity.radius.50',
  'proximity.radius.100',
  'proximity.radius.500',
  'proximity.denied',
  'proximity.unavailable',
  // TG-75 (task TG-776): the Android channel of the event reminders.
  'reminders.channel',
  'reminders.channelDescription',
];

/** Reads a dotted path under `notifications`; `undefined` when it does not exist. */
function text(locale: object, key: string): unknown {
  return key
    .split('.')
    .reduce<unknown>(
      (node, part) => (node as Record<string, unknown> | undefined)?.[part],
      (locale as Record<string, unknown>).notifications,
    );
}

// The stable codes of the domain of the preferences (backend/app/domain/notifications/errors.py):
// each one needs its own text, or the screen would show the generic message (gestio-errors §6).
const ERROR_CODES = [
  'NOTIFICATION_PREFERENCE_CATEGORIES_DUPLICATED',
  'NOTIFICATION_PREFERENCE_LEAD_TIMES_DUPLICATED',
  'NOTIFICATION_PREFERENCE_LEAD_TIMES_REQUIRED',
  'NOTIFICATION_PREFERENCE_LOCATION_INCOMPLETE',
  'NOTIFICATION_PREFERENCE_RADIUS_OUT_OF_RANGE',
];

describe('texts of the notification preferences (TG-74)', () => {
  it.each(Object.entries(locales))(
    '%s has the text of every error code, not empty',
    (_l, locale) => {
      const errors = (locale as unknown as { errors: Record<string, unknown> }).errors;
      const bad = ERROR_CODES.filter((code) => {
        const value = errors[code];
        return typeof value !== 'string' || value.trim() === '';
      });

      expect(bad).toEqual([]);
    },
  );

  it.each(Object.entries(locales))('%s has every key the screen uses, not empty', (_l, locale) => {
    const bad = KEYS.filter((key) => {
      const value = text(locale, key);
      return typeof value !== 'string' || value.trim() === '';
    });

    expect(bad).toEqual([]);
  });

  it.each([
    ['ca', ca, 'Pluja de meteors'],
    ['es', es, 'Lluvia de meteoros'],
  ])('%s names the meteor showers correctly', (_l, locale, name) => {
    expect(text(locale, 'categories.meteor_shower')).toBe(name);
  });

  it.each([
    ['ca', ca, 'Notificacions'],
    ['es', es, 'Notificaciones'],
    ['en', en, 'Notifications'],
  ])('%s has the text of the profile button', (_l, locale, name) => {
    expect(text(locale, 'profileButton')).toBe(name);
  });

  it.each([
    [
      'ca',
      ca,
      "Recordatoris d'esdeveniments",
      "Avisos abans dels esdeveniments astronòmics que segueixes o que t'interessen.",
    ],
    [
      'es',
      es,
      'Recordatorios de eventos',
      'Avisos antes de los eventos astronómicos que sigues o que te interesan.',
    ],
    [
      'en',
      en,
      'Event reminders',
      'Alerts before the astronomical events you follow or care about.',
    ],
  ])('%s has the texts of the reminders channel', (_l, locale, name, description) => {
    expect(text(locale, 'reminders.channel')).toBe(name);
    expect(text(locale, 'reminders.channelDescription')).toBe(description);
  });
});
