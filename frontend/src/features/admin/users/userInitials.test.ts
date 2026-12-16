// Imported inside each test so a missing module fails that test (red), not the whole file.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const load = (): typeof import('./userInitials') => require('./userInitials');

describe('userInitials (TG-78 TG-691)', () => {
  it('takes the first letter of the first two words, in capitals', () => {
    expect(load().userInitials('Ana Pérez', 'ana@example.test')).toBe('AP');
    expect(load().userInitials('ana pérez', 'ana@example.test')).toBe('AP');
  });

  it('uses only the first two words of a long name', () => {
    expect(load().userInitials('Josep Maria Serra Puig', 'j@example.test')).toBe('JM');
  });

  it('gives a single letter for a one-word name', () => {
    expect(load().userInitials('Ana', 'x@example.test')).toBe('A');
  });

  it('ignores the spaces around and between the words', () => {
    expect(load().userInitials('   ana    maria   ', 'x@example.test')).toBe('AM');
  });

  it('capitalises letters with accents and the ñ', () => {
    expect(load().userInitials('àlex ñandú', 'x@example.test')).toBe('ÀÑ');
  });

  it('skips a word that starts with an emoji instead of cutting it in half', () => {
    expect(load().userInitials('🚀 Ana', 'x@example.test')).toBe('A');
    expect(load().userInitials('Ana 🚀', 'x@example.test')).toBe('A');
  });

  it('falls back to the first letter of the email when there is no name', () => {
    expect(load().userInitials(null, 'marta@example.test')).toBe('M');
  });

  it('falls back to the email when the name is empty or blank', () => {
    expect(load().userInitials('', 'marta@example.test')).toBe('M');
    expect(load().userInitials('   ', 'marta@example.test')).toBe('M');
  });

  it('falls back to the email when the name has no letters at all', () => {
    expect(load().userInitials('🚀🚀', 'marta@example.test')).toBe('M');
  });

  it('always gives one or two characters', () => {
    const names = ['Ana Pérez', 'Ana', null, '', '  ', 'a b c d'];
    for (const name of names) {
      const initials = load().userInitials(name, 'zed@example.test');
      expect(initials.length).toBeGreaterThanOrEqual(1);
      expect(initials.length).toBeLessThanOrEqual(2);
    }
  });
});
