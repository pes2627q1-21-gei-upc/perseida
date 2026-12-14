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
  'noLeadTimesHint',
  'save',
  'saving',
  // TG-881: the question before leaving with changes.
  'leave.title',
  'leave.message',
  'leave.keep',
  'leave.discard',
  'loadingLabel',
  'retry',
  'retryHint',
  'profileButton',
  'profileDescription',
  // TG-880: one switch for each kind of notice.
  'switches.events',
  'switches.newFollowers',
  'switches.photoVotes',
  'switches.dailyImage',
  'switches.directMessages',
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
    ['ca', ca, 'En què vols rebre avisos', "Quan t'avisem dels esdeveniments"],
    ['es', es, 'En qué quieres recibir avisos', 'Cuándo te avisamos de los eventos'],
    ['en', en, 'What to notify you about', 'When we let you know about events'],
  ])('%s has the titles of the two sections', (_l, locale, categories, leadTimes) => {
    expect(text(locale, 'categoriesTitle')).toBe(categories);
    expect(text(locale, 'leadTimesTitle')).toBe(leadTimes);
  });

  it.each(Object.entries(locales))('TG-880 %s keeps no text of the proximity filter', (_l, l) => {
    expect(text(l, 'proximity')).toBeUndefined();
  });

  it.each([
    ['ca', ca, 'Notificacions'],
    ['es', es, 'Notificaciones'],
    ['en', en, 'Notifications'],
  ])('%s has the text of the profile button', (_l, locale, name) => {
    expect(text(locale, 'profileButton')).toBe(name);
  });

  it.each([
    ['ca', ca, 'Tria què vols rebre i quan'],
    ['es', es, 'Elige qué quieres recibir y cuándo'],
    ['en', en, 'Choose what you get and when'],
  ])('TG-882 %s says what the card of the profile is for', (_l, locale, description) => {
    expect(text(locale, 'profileDescription')).toBe(description);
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
