import type { NotificationPreferences } from './api/notificationPreferences';

const sameSet = (a: string[], b: string[]) =>
  a.length === b.length && a.every((item) => b.includes(item));

export function hasUnsavedChanges(
  saved: NotificationPreferences,
  draft: NotificationPreferences,
): boolean {
  return (
    !sameSet(saved.categories, draft.categories) ||
    !sameSet(saved.lead_times, draft.lead_times) ||
    saved.new_followers !== draft.new_followers ||
    saved.photo_votes !== draft.photo_votes ||
    saved.daily_image !== draft.daily_image ||
    saved.direct_messages !== draft.direct_messages
  );
}
