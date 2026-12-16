import type { TFunction } from 'i18next';

const MINUTE_MS = 60_000;

/**
 * How long a 24-hour photo has left: whole hours, or minutes in the last hour. The server hides
 * the expired ones, so one that runs out while on screen still reads one minute, never zero.
 */
export function formatTimeLeft(expiresAt: string, now: number, t: TFunction): string {
  const minutes = Math.max(1, Math.ceil((Date.parse(expiresAt) - now) / MINUTE_MS));
  if (minutes < 60) return t('stories.timeLeft.minutes', { count: minutes });
  return t('stories.timeLeft.hours', { count: Math.floor(minutes / 60) });
}
