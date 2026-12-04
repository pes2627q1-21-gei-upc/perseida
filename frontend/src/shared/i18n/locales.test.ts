import ca from '../../../locales/ca.json';
import en from '../../../locales/en.json';
import es from '../../../locales/es.json';

const locales = { ca, es, en };

/** Dotted path of every text in a locale file, e.g. `errors.NETWORK_ERROR`. */
function keysOf(node: object, prefix = ''): string[] {
  return Object.entries(node).flatMap(([key, value]) =>
    typeof value === 'object' && value !== null
      ? keysOf(value, `${prefix}${key}.`)
      : [`${prefix}${key}`],
  );
}

const allKeys = [...new Set(Object.values(locales).flatMap((locale) => keysOf(locale)))].sort();

describe('locales', () => {
  it.each(Object.entries(locales))(
    '%s has every key that any language has',
    (_language, locale) => {
      const missing = allKeys.filter((key) => !keysOf(locale).includes(key));

      expect(missing).toEqual([]);
    },
  );

  // TG-646 criterion 6: the texts of the outings on the map. The parity test above only
  // compares the languages with each other, so each new key is named here.
  it.each(Object.entries(locales))(
    '%s has the texts of the outings on the map',
    (_language, locale) => {
      const keys = keysOf(locale);

      for (const key of [
        'events.filter.outings',
        'events.empty.outings',
        'events.outings.kind',
        'events.outings.open',
        'events.outings.linkedEvent',
      ]) {
        expect(keys).toContain(key);
      }
    },
  );

  // TG-72: texts of the observation zones screen.
  it.each(Object.entries(locales))(
    '%s has the texts of the zones screen (TG-72)',
    (_language, locale) => {
      const keys = keysOf(locale);

      for (const key of [
        'zones.title',
        'zones.location.denied',
        'zones.location.unavailable',
        'zones.location.locating',
        'zones.location.retry',
      ]) {
        expect(keys).toContain(key);
      }
    },
  );

  // TG-72: texts of the list of recommended zones and of the button of the event summary.
  it.each(Object.entries(locales))(
    '%s has the texts of the list of zones (TG-72)',
    (_language, locale) => {
      const keys = keysOf(locale);
      const missing = [
        'zones.loading',
        'zones.retry',
        'zones.retryHint',
        'zones.empty',
        'zones.list.label',
        'zones.row.score',
        'zones.row.cloudCoverage',
        'zones.row.lightPollution',
        'zones.lightPollution.low',
        'zones.lightPollution.medium',
        'zones.lightPollution.high',
        'events.sheet.zones',
      ].filter((key) => !keys.includes(key));

      expect(missing).toEqual([]);
    },
  );

  // TG-51: texts of the filterable list of the Events tab.
  const searchKeys = [
    'events.search.categories',
    'events.search.range.label',
    'events.search.range.days7',
    'events.search.range.days30',
    'events.search.range.days90',
    'events.search.near.label',
    'events.search.near.locating',
    'events.search.near.denied',
    'events.search.near.unavailable',
    'events.search.distance',
    'events.search.results_one',
    'events.search.results_other',
    'events.search.empty',
    'events.search.openMap',
  ];

  it.each(Object.entries(locales))(
    '%s has the texts of the events search (TG-51)',
    (_language, locale) => {
      const keys = keysOf(locale);
      const missing = searchKeys.filter((key) => !keys.includes(key));

      expect(missing).toEqual([]);
    },
  );

  it.each(Object.entries(locales))(
    '%s interpolates the distance and the count of results (TG-51)',
    (_language, locale) => {
      const search = (locale as unknown as { events: { search?: Record<string, string> } }).events
        .search;

      expect(search?.distance).toContain('{{distance}}');
      expect(search?.results_other).toContain('{{count}}');
    },
  );

  // TG-53: texts of the subscriptions (tabs All | Mine, the star and the error of the catalogue).
  const subscriptionKeys = [
    'events.tabs.label',
    'events.tabs.all',
    'events.tabs.mine',
    'events.subscription.follow',
    'events.subscription.unavailable',
    'events.mine.empty',
    'errors.EVENT_ALREADY_ENDED',
  ];

  it.each(Object.entries(locales))(
    '%s has the texts of the subscriptions (TG-53)',
    (_language, locale) => {
      const keys = keysOf(locale);
      const missing = subscriptionKeys.filter((key) => !keys.includes(key));

      expect(missing).toEqual([]);
    },
  );

  it.each(Object.entries(locales))(
    '%s names the event in the star of the subscription (TG-53)',
    (_language, locale) => {
      const subscription = (
        locale as unknown as { events: { subscription?: Record<string, string> } }
      ).events.subscription;

      expect(subscription?.follow).toContain('{{title}}');
    },
  );

  it.each([
    ['ca', ca, 'Aquest esdeveniment ja ha acabat.'],
    ['es', es, 'Este evento ya ha terminado.'],
    ['en', en, 'This event has already ended.'],
  ])(
    '%s has the text of the catalogue for EVENT_ALREADY_ENDED (TG-53)',
    (_language, locale, text) => {
      expect((locale.errors as Record<string, string>).EVENT_ALREADY_ENDED).toBe(text);
    },
  );

  // TG-78 tasca 7 (criteris 13 i 14): texts per suspendre i reactivar comptes al panell.
  it.each(Object.entries(locales))(
    '%s has the texts of suspending and reactivating accounts (TG-78)',
    (_language, locale) => {
      const keys = keysOf(locale);

      for (const key of [
        'admin.users.actions.suspend',
        'admin.users.actions.reactivate',
        'admin.users.actions.disabled.self',
        'admin.users.actions.disabled.admin',
        'admin.users.suspendDialog.title',
        'admin.users.suspendDialog.message',
        'admin.users.suspendDialog.reasonLabel',
        'admin.users.suspendDialog.reasonPlaceholder',
        'admin.users.suspendDialog.counter',
        'admin.users.suspendDialog.errors.required',
        'admin.users.suspendDialog.errors.tooLong',
        'admin.users.suspendDialog.errors.invalid',
        'admin.users.suspendDialog.continue',
        'admin.users.suspendDialog.cancel',
        'admin.users.suspendDialog.back',
        'admin.users.suspendDialog.confirmTitle',
        'admin.users.suspendDialog.confirmMessage',
        'admin.users.suspendDialog.confirm',
        'admin.users.reactivateDialog.title',
        'admin.users.reactivateDialog.message',
        'admin.users.reactivateDialog.confirm',
        'admin.users.reactivateDialog.cancel',
        'admin.users.feedback.suspended',
        'admin.users.feedback.reactivated',
      ]) {
        expect(keys).toContain(key);
      }
    },
  );
  it.each([
    ['ca', ca, "Desat. S'enviarà quan tornis a tenir connexió."],
    ['es', es, 'Guardado. Se enviará cuando vuelvas a tener conexión.'],
    ['en', en, "Saved. It will be sent when you're back online."],
  ])('%s says a write was kept to send later (TG-66)', (_language, locale, text) => {
    expect((locale.offline as Record<string, string>).saved).toBe(text);
  });
});
import ca from '../../../locales/ca.json';
import en from '../../../locales/en.json';
import es from '../../../locales/es.json';

const locales = { ca, es, en };

/** Dotted path of every text in a locale file, e.g. `errors.NETWORK_ERROR`. */
function keysOf(node: object, prefix = ''): string[] {
  return Object.entries(node).flatMap(([key, value]) =>
    typeof value === 'object' && value !== null
      ? keysOf(value, `${prefix}${key}.`)
      : [`${prefix}${key}`],
  );
}

const allKeys = [...new Set(Object.values(locales).flatMap((locale) => keysOf(locale)))].sort();

describe('locales', () => {
  it.each(Object.entries(locales))(
    '%s has every key that any language has',
    (_language, locale) => {
      const missing = allKeys.filter((key) => !keysOf(locale).includes(key));

      expect(missing).toEqual([]);
    },
  );

  // TG-646 criterion 6: the texts of the outings on the map. The parity test above only
  // compares the languages with each other, so each new key is named here.
  it.each(Object.entries(locales))(
    '%s has the texts of the outings on the map',
    (_language, locale) => {
      const keys = keysOf(locale);

      for (const key of [
        'events.filter.outings',
        'events.empty.outings',
        'events.outings.kind',
        'events.outings.open',
        'events.outings.linkedEvent',
      ]) {
        expect(keys).toContain(key);
      }
    },
  );

  // TG-72: texts of the observation zones screen.
  it.each(Object.entries(locales))(
    '%s has the texts of the zones screen (TG-72)',
    (_language, locale) => {
      const keys = keysOf(locale);

      for (const key of [
        'zones.title',
        'zones.location.denied',
        'zones.location.unavailable',
        'zones.location.locating',
        'zones.location.retry',
      ]) {
        expect(keys).toContain(key);
      }
    },
  );

  // TG-72: texts of the list of recommended zones and of the button of the event summary.
  it.each(Object.entries(locales))(
    '%s has the texts of the list of zones (TG-72)',
    (_language, locale) => {
      const keys = keysOf(locale);
      const missing = [
        'zones.loading',
        'zones.retry',
        'zones.retryHint',
        'zones.empty',
        'zones.list.label',
        'zones.row.score',
        'zones.row.cloudCoverage',
        'zones.row.lightPollution',
        'zones.lightPollution.low',
        'zones.lightPollution.medium',
        'zones.lightPollution.high',
        'events.sheet.zones',
      ].filter((key) => !keys.includes(key));

      expect(missing).toEqual([]);
    },
  );

  // TG-51: texts of the filterable list of the Events tab.
  const searchKeys = [
    'events.search.categories',
    'events.search.range.label',
    'events.search.range.days7',
    'events.search.range.days30',
    'events.search.range.days90',
    'events.search.near.label',
    'events.search.near.locating',
    'events.search.near.denied',
    'events.search.near.unavailable',
    'events.search.distance',
    'events.search.results_one',
    'events.search.results_other',
    'events.search.empty',
    'events.search.openMap',
  ];

  it.each(Object.entries(locales))(
    '%s has the texts of the events search (TG-51)',
    (_language, locale) => {
      const keys = keysOf(locale);
      const missing = searchKeys.filter((key) => !keys.includes(key));

      expect(missing).toEqual([]);
    },
  );

  it.each(Object.entries(locales))(
    '%s interpolates the distance and the count of results (TG-51)',
    (_language, locale) => {
      const search = (locale as unknown as { events: { search?: Record<string, string> } }).events
        .search;

      expect(search?.distance).toContain('{{distance}}');
      expect(search?.results_other).toContain('{{count}}');
    },
  );

  // TG-53: texts of the subscriptions (tabs All | Mine, the star and the error of the catalogue).
  const subscriptionKeys = [
    'events.tabs.label',
    'events.tabs.all',
    'events.tabs.mine',
    'events.subscription.follow',
    'events.subscription.unavailable',
    'events.mine.empty',
    'errors.EVENT_ALREADY_ENDED',
  ];

  it.each(Object.entries(locales))(
    '%s has the texts of the subscriptions (TG-53)',
    (_language, locale) => {
      const keys = keysOf(locale);
      const missing = subscriptionKeys.filter((key) => !keys.includes(key));

      expect(missing).toEqual([]);
    },
  );

  it.each(Object.entries(locales))(
    '%s names the event in the star of the subscription (TG-53)',
    (_language, locale) => {
      const subscription = (
        locale as unknown as { events: { subscription?: Record<string, string> } }
      ).events.subscription;

      expect(subscription?.follow).toContain('{{title}}');
    },
  );

  it.each([
    ['ca', ca, 'Aquest esdeveniment ja ha acabat.'],
    ['es', es, 'Este evento ya ha terminado.'],
    ['en', en, 'This event has already ended.'],
  ])(
    '%s has the text of the catalogue for EVENT_ALREADY_ENDED (TG-53)',
    (_language, locale, text) => {
      expect((locale.errors as Record<string, string>).EVENT_ALREADY_ENDED).toBe(text);
    },
  );

  it.each([
    ['ca', ca, "Desat. S'enviarà quan tornis a tenir connexió."],
    ['es', es, 'Guardado. Se enviará cuando vuelvas a tener conexión.'],
    ['en', en, "Saved. It will be sent when you're back online."],
  ])('%s says a write was kept to send later (TG-66)', (_language, locale, text) => {
    expect((locale.offline as Record<string, string>).saved).toBe(text);
  });

  it.each([
    ['ca', ca, 'Resposta desada. Veuràs el resultat quan tinguis connexió.'],
    ['es', es, 'Respuesta guardada. Verás el resultado cuando tengas conexión.'],
    ['en', en, "Answer saved. You'll see the result when you're back online."],
  ])('%s says the answer to the quiz was kept to send later (TG-66)', (_language, locale, text) => {
    expect((locale.offline as Record<string, string>).quizSaved).toBe(text);
  });
});
