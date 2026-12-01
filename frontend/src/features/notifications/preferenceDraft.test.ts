import { defaultPreferenceDraft, hasUnsavedChanges } from './preferenceDraft';

const place = { latitude: 41.3874, longitude: 2.1686, radius_km: 50 };
const saved = {
  categories: ['lunar', 'solar'] as ('lunar' | 'solar')[],
  lead_times: ['1h', '1d'] as ('1h' | '1d')[],
  location: place,
};

describe('defaultPreferenceDraft (TG-74)', () => {
  it('has the 4 categories, lead time 1d and no location', () => {
    expect([...defaultPreferenceDraft.categories].sort()).toEqual([
      'launch',
      'lunar',
      'meteor_shower',
      'solar',
    ]);
    expect(defaultPreferenceDraft.lead_times).toEqual(['1d']);
    expect(defaultPreferenceDraft.location).toBeNull();
  });
});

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

  it('compares the location by value, not by reference', () => {
    expect(hasUnsavedChanges(saved, { ...saved, location: { ...place } })).toBe(false);
  });

  it('is false when both have no location', () => {
    expect(hasUnsavedChanges({ ...saved, location: null }, { ...saved, location: null })).toBe(
      false,
    );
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

  it.each([
    ['latitude', { ...place, latitude: 40 }],
    ['longitude', { ...place, longitude: 3 }],
    ['radius_km', { ...place, radius_km: 100 }],
  ])('is true when the %s of the location changes', (_, location) => {
    expect(hasUnsavedChanges(saved, { ...saved, location })).toBe(true);
  });

  it('is true when the location is added or removed', () => {
    expect(hasUnsavedChanges({ ...saved, location: null }, saved)).toBe(true);
    expect(hasUnsavedChanges(saved, { ...saved, location: null })).toBe(true);
  });
});
