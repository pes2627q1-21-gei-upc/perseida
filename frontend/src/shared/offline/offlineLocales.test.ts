/** TG-66 #793/#794 (PR 5b): the new texts of the offline mode exist in ca, es and en. */
import ca from '../../../locales/ca.json';
import en from '../../../locales/en.json';
import es from '../../../locales/es.json';

const LOCALES = [
  ['ca', ca],
  ['es', es],
  ['en', en],
] as const;

const KINDS = [
  'outing_create',
  'outing_update',
  'outing_delete',
  'post_create',
  'post_update',
  'post_delete',
  'subscription_subscribe',
  'subscription_unsubscribe',
  'quiz_answer',
  'follow_set',
];

const KEYS = [
  'offline.conflict',
  'offline.updatedAt',
  'offline.bannerVolatile',
  'offline.pending.title',
  'offline.pending.empty',
  'offline.pending.retry',
  'offline.pending.discard',
  'offline.pending.status.pending',
  'offline.pending.status.sending',
  'offline.pending.status.failed',
  ...KINDS.map((kind) => `offline.pending.kind.${kind}`),
  'errors.STALE_WRITE',
];

function read(locale: object, key: string): unknown {
  return key
    .split('.')
    .reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], locale);
}

describe.each(LOCALES)('offline texts of PR 5b in %s (TG-66)', (_, locale) => {
  it.each(KEYS)('has %s', (key) => {
    const text = read(locale, key);
    expect(typeof text).toBe('string');
    expect((text as string).trim()).not.toBe('');
  });

  it('puts the date in «updated at»', () => {
    expect(read(locale, 'offline.updatedAt')).toContain('{{date}}');
  });

  it.each(['offline.pending.noticePending', 'offline.pending.noticeFailed'])(
    'has %s in singular and plural, with the count',
    (key) => {
      for (const suffix of ['_one', '_other']) {
        expect(read(locale, `${key}${suffix}`)).toContain('{{count}}');
      }
    },
  );
});

/** TG-62: the text of the follows in the queue, in each language. */
describe('the pending follow (TG-62)', () => {
  it.each([
    ['ca', ca, 'Seguir o deixar de seguir'],
    ['es', es, 'Seguir o dejar de seguir'],
    ['en', en, 'Follow or unfollow'],
  ] as const)('%s says «%s»', (_name, locale, text) => {
    expect(read(locale, 'offline.pending.kind.follow_set')).toBe(text);
  });
});
