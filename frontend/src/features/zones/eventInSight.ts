import type { Position } from '../../shared/location/position';
import { distanceKm } from '../events/distance';

/**
 * How far an event with a place can be and still be worth observing from the position (TG-969):
 * the default radius of the events API. One for every category for now.
 */
export const EVENT_SIGHT_RADIUS_KM = 500;

/**
 * Whether the event happens too far from the position to be seen from there (TG-969). An event
 * with no place (`null`) is seen from anywhere; one not known yet (`undefined`) is not judged.
 */
export function isEventOutOfSight(
  eventPlace: Position | null | undefined,
  position: Position,
): boolean {
  if (!eventPlace) return false;
  return distanceKm(position, eventPlace) > EVENT_SIGHT_RADIUS_KM;
}
