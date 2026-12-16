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
        // TG-969: the event happens too far away to be seen from the position.
        'zones.outOfSight',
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
    'events.search.mapFilters',
    'events.search.favorites',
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

  // TG-76: texts of the «Add to calendar» button of the event sheet. The parity test only
  // compares the languages with each other, so each new key is named here.
  it.each(Object.entries(locales))(
    '%s has the texts of the add to calendar button (TG-76)',
    (_language, locale) => {
      const keys = keysOf(locale);

      for (const key of ['events.calendar.preparing', 'events.calendar.retry']) {
        expect(keys).toContain(key);
      }
    },
  );

  // TG-78 tasca 7 (criteris 13 i 14): texts per suspendre i reactivar comptes al panell.
  it.each(Object.entries(locales))(
    '%s has the texts of suspending and reactivating accounts (TG-78)',
    (_language, locale) => {
      const keys = keysOf(locale);

      for (const key of [
        'admin.users.actions.suspend',
        'admin.users.actions.suspendUser',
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

  it('has a localized generic suspend action for long account names (TG-937)', () => {
    expect(ca.admin.users.actions.suspendUser).toBe('Suspèn usuari');
    expect(es.admin.users.actions.suspendUser).toBe('Suspender usuario');
    expect(en.admin.users.actions.suspendUser).toBe('Suspend user');
  });
  it.each([
    ['ca', ca, "Desat. S'enviarà quan tornis a tenir connexió."],
    ['es', es, 'Guardado. Se enviará cuando vuelvas a tener conexión.'],
    ['en', en, "Saved. It will be sent when you're back online."],
  ])('%s says a write was kept to send later (TG-66)', (_language, locale, text) => {
    expect((locale.offline as unknown as Record<string, string>).saved).toBe(text);
  });

  it.each([
    ['ca', ca, 'Resposta desada. Veuràs el resultat quan tinguis connexió.'],
    ['es', es, 'Respuesta guardada. Verás el resultado cuando tengas conexión.'],
    ['en', en, "Answer saved. You'll see the result when you're back online."],
  ])('%s says the answer to the quiz was kept to send later (TG-66)', (_language, locale, text) => {
    expect((locale.offline as unknown as Record<string, string>).quizSaved).toBe(text);
  });

  // TG-55: texts of the technical sheet of an event.
  const prefixed = (prefix: string, names: string[]) => names.map((name) => `${prefix}.${name}`);
  const detailsKeys = [
    'events.details.title',
    'events.details.loading',
    'events.details.notAvailable',
    'events.details.retry',
    'events.details.retryHint',
    'events.details.sectionData',
    'events.details.apsis.perigee',
    'events.details.apsis.apogee',
    'events.details.radiantCoordinates',
    'events.details.radiantCoordinatesSpoken',
    'events.details.durationCaption',
    'events.details.eclipse.unknown',
    ...prefixed('events.details.fields', [
      'status',
      'rocket',
      'provider',
      'missionType',
      'orbit',
      'pad',
      'illumination',
      'distance',
      'angularDiameter',
      'apsis',
      'eclipseType',
      'umbralMagnitude',
      'penumbralMagnitude',
      'zhr',
      'peak',
      'period',
      'radiant',
      'velocity',
      'populationIndex',
      'obscuration',
      'magnitude',
      'maxTime',
      'duration',
    ]),
    ...prefixed('events.details.units', ['km', 'arcmin', 'kmPerS', 'zhr']),
    ...prefixed('events.details.unitsSpoken', ['km', 'arcmin', 'kmPerS', 'zhr']),
    ...prefixed('events.details.eclipse.solar', ['total', 'annular', 'partial', 'hybrid']),
    ...prefixed('events.details.eclipse.lunar', ['total', 'partial', 'penumbral']),
    ...prefixed('events.details.local', [
      'title',
      'locating',
      'loading',
      'denied',
      'ask',
      'openSettings',
      'unavailable',
      'notVisible',
    ]),
  ];

  it.each(Object.entries(locales))(
    '%s has the texts of the technical sheet (TG-55)',
    (_language, locale) => {
      const keys = keysOf(locale);
      const missing = detailsKeys.filter((key) => !keys.includes(key));

      expect(missing).toEqual([]);
    },
  );

  it.each(Object.entries(locales))(
    '%s interpolates the radiant coordinates of the technical sheet (TG-55)',
    (_language, locale) => {
      const details = (locale as unknown as { events: { details?: Record<string, string> } }).events
        .details;

      for (const key of ['radiantCoordinates', 'radiantCoordinatesSpoken']) {
        expect(details?.[key]).toContain('{{ra}}');
        expect(details?.[key]).toContain('{{dec}}');
      }
    },
  );

  it.each([
    ['ca', 'A prop del perigeu', "A prop de l'apogeu"],
    ['es', 'Cerca del perigeo', 'Cerca del apogeo'],
    ['en', 'Near perigee', 'Near apogee'],
  ])('%s says the Moon is near its apsis, not at it (TG-55)', (language, perigee, apogee) => {
    const details = (
      locales[language as keyof typeof locales] as unknown as {
        events: { details: { apsis: Record<string, string> } };
      }
    ).events.details.apsis;

    expect(details.perigee).toBe(perigee);
    expect(details.apogee).toBe(apogee);
  });

  // TG-81: the status of a message or a post of the author while it is moderated, shared by
  // the bubble of the chats and the post. The parity test only compares the languages.
  it.each([
    ['ca', ca, "S'està avaluant", 'En revisió', "Només tu el veus fins que s'aprovi"],
    ['es', es, 'Se está evaluando', 'En revisión', 'Solo tú lo ves hasta que se apruebe'],
    ['en', en, 'Being checked', 'Under review', 'Only you can see it until it is approved'],
  ])(
    'tg81 locales: %s has the texts of the moderation status (TG-81)',
    (_language, locale, pending, inReview, onlyYou) => {
      const moderation = (locale as unknown as { moderation?: Record<string, unknown> }).moderation;

      expect(moderation).toMatchObject({
        status: { pending, in_review: inReview },
        onlyYou,
      });
    },
  );

  // TG-967: the two new options of the theme dropdown. The parity test only compares languages.
  it.each([
    ['ca', ca, 'Posta', 'Vermell'],
    ['es', es, 'Atardecer', 'Rojo'],
    ['en', en, 'Sunset', 'Red'],
  ])('%s has the texts of the new themes (TG-967)', (_language, locale, posta, vermell) => {
    const theme = (locale as unknown as { profile: { theme: Record<string, string> } }).profile
      .theme;

    expect(theme.posta).toBe(posta);
    expect(theme.vermell).toBe(vermell);
  });
});
