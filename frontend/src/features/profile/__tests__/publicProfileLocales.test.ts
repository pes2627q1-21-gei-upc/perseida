import ca from '../../../../locales/ca.json';
import en from '../../../../locales/en.json';
import es from '../../../../locales/es.json';

type Tree = { [key: string]: string | Tree };

const KEYS = [
  'linkHint',
  'loading',
  'sendMessage',
  'sendMessageHint',
  'title',
  'unknownUser',
] as const;

describe('public profile texts (TG-669)', () => {
  it.each([
    ['ca', ca],
    ['es', es],
    ['en', en],
  ])('has every text of the public profile in %s', (_language, file) => {
    const tree = (file as unknown as { profile: { public?: Tree } }).profile.public ?? {};
    for (const key of KEYS) expect(typeof tree[key]).toBe('string');
    expect(Object.keys(tree).sort()).toEqual([...KEYS].sort());
  });

  it('keeps the name in the hints, so a screen reader says whose profile or chat it is', () => {
    for (const file of [ca, es, en]) {
      const tree = (file as unknown as { profile: { public: Record<string, string> } }).profile
        .public;
      expect(tree.sendMessageHint).toContain('{{name}}');
      expect(tree.linkHint).toContain('{{name}}');
    }
  });
});
