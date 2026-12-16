// TG-62: the texts of the new error codes of the follows, approved in the catalogue.
import ca from '../../../locales/ca.json';
import en from '../../../locales/en.json';
import es from '../../../locales/es.json';
import i18n from '../../shared/i18n';

const APPROVED: Record<string, { ca: string; es: string; en: string }> = {
  CANNOT_FOLLOW_SELF: {
    ca: 'No et pots seguir a tu mateix.',
    es: 'No puedes seguirte a ti mismo.',
    en: "You can't follow yourself.",
  },
  USER_NOT_FOLLOWABLE: {
    ca: 'No pots seguir aquest compte ara mateix.',
    es: 'No puedes seguir esta cuenta ahora mismo.',
    en: "You can't follow this account right now.",
  },
  FOLLOW_BLOCKED: {
    ca: 'No pots seguir aquest usuari.',
    es: 'No puedes seguir a este usuario.',
    en: "You can't follow this user.",
  },
  INVALID_FOLLOW_CURSOR: {
    // Aligned with the other cursor codes (INVALID_USER_CURSOR): it says to reload the list.
    ca: 'La pàgina demanada no és vàlida. Torna a carregar la llista.',
    es: 'La página solicitada no es válida. Vuelve a cargar la lista.',
    en: "The requested page isn't valid. Please reload the list.",
  },
};

const errors = (file: unknown) => (file as { errors: Record<string, string> }).errors;

describe('follow error texts (TG-62, approved catalogue)', () => {
  it.each(Object.keys(APPROVED))('%s has the approved text in ca, es and en', (code) => {
    expect(errors(ca)[code]).toBe(APPROVED[code]?.ca);
    expect(errors(es)[code]).toBe(APPROVED[code]?.es);
    expect(errors(en)[code]).toBe(APPROVED[code]?.en);
  });
});

// TG-62 (PR 4a): the texts of the follow button and of the counters of the public profile.
type Tree = { [key: string]: string | Tree };
const follows = (file: unknown) => (file as { follows?: Tree }).follows ?? {};

function leaves(tree: Tree, prefix = ''): Record<string, string> {
  return Object.entries(tree).reduce<Record<string, string>>(
    (all, [key, value]) =>
      typeof value === 'string'
        ? { ...all, [`${prefix}${key}`]: value }
        : { ...all, ...leaves(value, `${prefix}${key}.`) },
    {},
  );
}
const placeholders = (text: string) =>
  [...text.matchAll(/{{\s*(\w+)\s*}}/g)].map((m) => m[1]).sort();

const REQUIRED = [
  'follow.label',
  'follow.a11y',
  'unfollow.label',
  'unfollow.a11y',
  'unfollow.confirmTitle',
  'unfollow.confirmMessage',
  'unfollow.confirm',
  'unfollow.cancel',
  'unavailable',
  'retry',
  'announce.followed',
  'announce.unfollowed',
  'pending',
  'counts.followers_one',
  'counts.followers_other',
  'counts.following_one',
  'counts.following_other',
  'card.viewProfile',
  'card.close',
  'card.title',
  'card.openHint',
];

describe('follows.* texts (TG-62 PR 4a, parity ca/es/en)', () => {
  const texts = { ca: leaves(follows(ca)), es: leaves(follows(es)), en: leaves(follows(en)) };

  it.each(REQUIRED)('%s exists in ca, es and en, not empty', (key) => {
    for (const language of ['ca', 'es', 'en'] as const) {
      expect(texts[language][key]?.trim()).toBeTruthy();
    }
  });

  it('has the same keys in the three languages', () => {
    expect(Object.keys(texts.es).sort()).toEqual(Object.keys(texts.ca).sort());
    expect(Object.keys(texts.en).sort()).toEqual(Object.keys(texts.ca).sort());
  });

  it('keeps the same {{placeholders}} in every language', () => {
    for (const key of Object.keys(texts.ca)) {
      expect(placeholders(texts.es[key] ?? '')).toEqual(placeholders(texts.ca[key]!));
      expect(placeholders(texts.en[key] ?? '')).toEqual(placeholders(texts.ca[key]!));
    }
  });

  it.each([
    'follow.a11y',
    'unfollow.a11y',
    'unfollow.confirmTitle',
    'announce.followed',
    'announce.unfollowed',
    'card.title',
    'card.openHint',
  ])('%s says the name of the user', (key) => {
    expect(texts.ca[key]).toContain('{{name}}');
  });

  it('has the Catalan texts of the contract', () => {
    expect(texts.ca).toMatchObject({
      'follow.label': 'Segueix',
      'follow.a11y': 'Segueix {{name}}',
      'unfollow.label': 'Deixa de seguir',
      'unfollow.a11y': 'Deixa de seguir {{name}}',
      'unfollow.confirmTitle': 'Deixar de seguir {{name}}?',
      'unfollow.confirmMessage': 'Podràs tornar a seguir aquest compte quan vulguis.',
      'announce.followed': 'Ara segueixes {{name}}',
      'announce.unfollowed': 'Has deixat de seguir {{name}}',
      pending: "S'enviarà quan hi hagi connexió",
    });
  });

  // TG-62 (PR 4b): the quick card of a user.
  it('has the texts of the quick card of a user in the three languages', () => {
    expect(texts.ca).toMatchObject({
      'card.viewProfile': 'Veure perfil',
      'card.close': 'Tanca',
      'card.title': 'Targeta de {{name}}',
    });
    expect(texts.es).toMatchObject({
      'card.viewProfile': 'Ver perfil',
      'card.close': 'Cerrar',
      'card.title': 'Tarjeta de {{name}}',
    });
    expect(texts.en).toMatchObject({
      'card.viewProfile': 'View profile',
      'card.close': 'Close',
      'card.title': "{{name}}'s card",
    });
  });

  // TG-62 (PR 4b, review): what a screen reader says on the name that opens the card.
  it('has the hint of the name that opens the card in the three languages', () => {
    expect(texts.ca['card.openHint']).toBe('Obre la targeta de {{name}}');
    expect(texts.es['card.openHint']).toBe('Abre la tarjeta de {{name}}');
    expect(texts.en['card.openHint']).toBe("Open {{name}}'s card");
  });
});

describe('follows.unfollow.confirmMessage is neutral, with no gendered pronoun (TG-62 PR 4a)', () => {
  it.each([
    ['ca', 'Podràs tornar a seguir aquest compte quan vulguis.'],
    ['es', 'Podrás volver a seguir esta cuenta cuando quieras.'],
    ['en', 'You can follow this account again whenever you like.'],
  ])('%s', (language, text) => {
    const file = { ca, es, en }[language as 'ca' | 'es' | 'en'];
    expect(leaves(follows(file))['unfollow.confirmMessage']).toBe(text);
  });
});

describe('follows.counts plurals (TG-62 PR 4a)', () => {
  it.each([
    ['ca', 'followers', 1, '1 seguidor'],
    ['ca', 'followers', 2, '2 seguidors'],
    ['ca', 'following', 1, '1 seguit'],
    ['ca', 'following', 2, '2 seguits'],
    ['es', 'followers', 1, '1 seguidor'],
    ['es', 'followers', 2, '2 seguidores'],
    ['es', 'following', 1, '1 seguido'],
    ['es', 'following', 2, '2 seguidos'],
    ['en', 'followers', 1, '1 follower'],
    ['en', 'followers', 2, '2 followers'],
    ['en', 'following', 1, '1 following'],
    ['en', 'following', 2, '2 following'],
  ])('%s %s with %i is «%s»', async (language, kind, count, expected) => {
    await i18n.changeLanguage(language);

    expect(i18n.t(`follows.counts.${kind}`, { count })).toBe(expected);
  });

  afterAll(() => i18n.changeLanguage('ca'));
});

// TG-62 (PR 5): the texts of the lists of followers and followed.
describe('follows.list texts (TG-62 PR 5)', () => {
  const texts = { ca: leaves(follows(ca)), es: leaves(follows(es)), en: leaves(follows(en)) };
  const LIST = {
    ca: {
      'list.title.followers': 'Seguidors',
      'list.title.following': 'Seguits',
      'list.tabs.followers': 'Seguidors',
      'list.tabs.following': 'Seguits',
      'list.empty.followers': 'Encara no hi ha seguidors',
      'list.empty.following': 'Aquest usuari encara no segueix ningú',
      'list.emptyOwn.followers': 'Encara no tens seguidors',
      'list.emptyOwn.following': 'Encara no segueixes ningú',
      'list.offline': 'Les llistes de seguidors i seguits necessiten connexió.',
      'list.loadingMore': 'Carregant més usuaris',
    },
    es: {
      'list.title.followers': 'Seguidores',
      'list.title.following': 'Seguidos',
      'list.tabs.followers': 'Seguidores',
      'list.tabs.following': 'Seguidos',
      'list.empty.followers': 'Todavía no hay seguidores',
      'list.empty.following': 'Este usuario todavía no sigue a nadie',
      'list.emptyOwn.followers': 'Todavía no tienes seguidores',
      'list.emptyOwn.following': 'Todavía no sigues a nadie',
      'list.offline': 'Las listas de seguidores y seguidos necesitan conexión.',
      'list.loadingMore': 'Cargando más usuarios',
    },
    en: {
      'list.title.followers': 'Followers',
      'list.title.following': 'Following',
      'list.tabs.followers': 'Followers',
      'list.tabs.following': 'Following',
      'list.empty.followers': 'No followers yet',
      'list.empty.following': 'Not following anyone yet',
      'list.emptyOwn.followers': 'You have no followers yet',
      'list.emptyOwn.following': "You're not following anyone yet",
      'list.offline': 'The followers and following lists need a connection.',
      'list.loadingMore': 'Loading more users',
    },
  } as const;

  it.each(['ca', 'es', 'en'] as const)('has the texts of the lists in %s', (language) => {
    expect(texts[language]).toMatchObject(LIST[language]);
  });

  it.each(Object.keys(LIST.ca))('%s exists in the three languages', (key) => {
    for (const language of ['ca', 'es', 'en'] as const) {
      expect(texts[language][key]?.trim()).toBeTruthy();
    }
  });
});

// TG-62 (PR 5, review fix 10): the retry of the lists has its own key, not the one of the profile.
describe('follows.list.retry (TG-62 PR 5, review fix 10)', () => {
  it.each([
    ['ca', ca],
    ['es', es],
    ['en', en],
  ])('exists in %s and says the same as the retry of the profile', (_language, file) => {
    const retry = leaves(follows(file))['list.retry'];
    expect(retry?.trim()).toBeTruthy();
    expect(retry).toBe((file as { profile: { retry: string } }).profile.retry);
  });
});
