import { memberSinceDate } from '../memberSince';

describe('memberSinceDate (TG-669)', () => {
  it('writes the date of sign-up in long format in the language of the app', () => {
    expect(memberSinceDate('2026-03-14T09:15:00Z', 'ca')).toBe('14 de març de 2026');
    expect(memberSinceDate('2026-03-14T09:15:00Z', 'en')).toBe('March 14, 2026');
  });

  it('is empty for an invalid date, so the line is left out and not the whole screen', () => {
    expect(memberSinceDate('not a date', 'ca')).toBe('');
  });
});
