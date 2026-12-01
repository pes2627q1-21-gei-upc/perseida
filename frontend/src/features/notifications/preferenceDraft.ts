import type { NotificationPreferences } from './api/notificationPreferences';

export const defaultPreferenceDraft: NotificationPreferences = {
  categories: ['lunar', 'solar', 'meteor_shower', 'launch'],
  lead_times: ['1d'],
  location: null,
};

const sameSet = (a: string[], b: string[]) =>
  a.length === b.length && a.every((item) => b.includes(item));

export function hasUnsavedChanges(
  saved: NotificationPreferences,
  draft: NotificationPreferences,
): boolean {
  const { location: a } = saved;
  const { location: b } = draft;
  const sameLocation =
    a === null || b === null
      ? a === b
      : a.latitude === b.latitude && a.longitude === b.longitude && a.radius_km === b.radius_km;
  return (
    !sameSet(saved.categories, draft.categories) ||
    !sameSet(saved.lead_times, draft.lead_times) ||
    !sameLocation
  );
}
