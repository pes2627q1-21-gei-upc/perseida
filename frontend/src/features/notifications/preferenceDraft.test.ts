import { hasUnsavedChanges } from './preferenceDraft';

const saved = {
  categories: ['lunar', 'solar'] as ('lunar' | 'solar')[],
  lead_times: ['1h', '1d'] as ('1h' | '1d')[],
  location: null,
  new_followers: true,
  photo_votes: true,
  daily_image: true,
  direct_messages: true,
};

describe('hasUnsavedChanges (TG-74)', () => {
  it('is false for the same values', () => {
    expect(hasUnsavedChanges(saved, { ...saved })).toBe(false);
  });

  it('ignores the order of categories and lead times', () => {
    expect(
      hasUnsavedChanges(saved, {
        ...saved,
        categories: ['solar', 'lunar'],
        lead_times: ['1d', '1h'],
      }),
    ).toBe(false);
  });

  it('is true when a category is added or removed', () => {
    expect(hasUnsavedChanges(saved, { ...saved, categories: ['lunar'] })).toBe(true);
    expect(hasUnsavedChanges(saved, { ...saved, categories: ['lunar', 'solar', 'launch'] })).toBe(
      true,
    );
  });

  it('is true when a lead time changes', () => {
    expect(hasUnsavedChanges(saved, { ...saved, lead_times: ['1h', '7d'] })).toBe(true);
  });

  it.each(['new_followers', 'photo_votes', 'daily_image', 'direct_messages'] as const)(
    'TG-880 is true when the switch %s changes',
    (field) => {
      expect(hasUnsavedChanges(saved, { ...saved, [field]: false })).toBe(true);
    },
  );
});
