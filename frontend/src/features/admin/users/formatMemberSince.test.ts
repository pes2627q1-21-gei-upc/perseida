// Imported inside each test so a missing module fails that test (red), not the whole file.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const load = (): typeof import('./formatMemberSince') => require('./formatMemberSince');

describe('formatMemberSince (TG-78 TG-691)', () => {
  const SIGN_UP = '2026-03-05T10:00:00Z';

  it('writes the date in Catalan', () => {
    // «del» or «de» depending on the ICU version of the machine.
    expect(load().formatMemberSince(SIGN_UP, 'ca')).toMatch(/^5 de març d(e|el) 2026$/);
  });

  it('writes the date in Spanish', () => {
    expect(load().formatMemberSince(SIGN_UP, 'es')).toBe('5 de marzo de 2026');
  });

  it('writes the date in English', () => {
    expect(load().formatMemberSince(SIGN_UP, 'en')).toBe('March 5, 2026');
  });

  it('uses UTC, so the day does not depend on the time zone of the machine', () => {
    expect(load().formatMemberSince('2026-03-05T23:59:59Z', 'en')).toBe('March 5, 2026');
    expect(load().formatMemberSince('2026-12-31T23:59:59Z', 'en')).toBe('December 31, 2026');
    expect(load().formatMemberSince('2027-01-01T00:00:00Z', 'en')).toBe('January 1, 2027');
  });
});
