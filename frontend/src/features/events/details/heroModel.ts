import type { TFunction } from 'i18next';

import type { EventCategory } from '../api/getEvents';
import { type ClassifiedEvent, hasEnded } from '../classifyEvents';
import { formatEventWhen, formatEventWhere } from '../formatEvent';

/** What the head of the sheet shows; the sheet itself only says the category. */
export interface HeroModel {
  title: string;
  categoryLabel: string;
  /** "Active now", or `null` when the event is not happening. */
  activeLabel: string | null;
  whenText: string | null;
  whereText: string | null;
}

/**
 * The head of the sheet. The sheet of the API has no title nor dates: they come from the event
 * in the lists of the app. When it is not among them (a link to a past event) the page is still
 * right: it says what it is, "Technical sheet", and the category.
 */
export function heroModel(
  event: ClassifiedEvent | undefined,
  category: EventCategory,
  t: TFunction,
  locale: string,
): HeroModel {
  const categoryLabel = t(`events.category.${category}`);
  if (!event) {
    return {
      title: t('events.details.title'),
      categoryLabel,
      activeLabel: null,
      whenText: null,
      whereText: null,
    };
  }
  return {
    title: event.title,
    categoryLabel,
    activeLabel: hasEnded(event)
      ? t('events.status.ended')
      : event.status === 'active'
        ? t('events.status.active')
        : null,
    whenText: formatEventWhen(event, locale),
    whereText: formatEventWhere(event.location, t, locale),
  };
}
