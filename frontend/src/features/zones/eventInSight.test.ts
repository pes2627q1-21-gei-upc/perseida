import { distanceKm } from '../events/distance';
import { EVENT_SIGHT_RADIUS_KM, isEventOutOfSight } from './eventInSight';

const BARCELONA = { latitude: 41.3874, longitude: 2.1686 };
const GIRONA = { latitude: 41.9794, longitude: 2.8214 };
const CAPE_CANAVERAL = { latitude: 28.5618, longitude: -80.577 };

describe('isEventOutOfSight (TG-969)', () => {
  it('is never out of sight when the event has no place: it is seen from anywhere', () => {
    expect(isEventOutOfSight(null, BARCELONA)).toBe(false);
  });

  it('is not out of sight while the event is not known yet', () => {
    expect(isEventOutOfSight(undefined, BARCELONA)).toBe(false);
  });

  it('is in sight when the event happens nearby', () => {
    expect(isEventOutOfSight(GIRONA, BARCELONA)).toBe(false);
  });

  it('is out of sight when the event happens thousands of kilometres away', () => {
    expect(isEventOutOfSight(CAPE_CANAVERAL, BARCELONA)).toBe(true);
  });

  it('keeps the event in sight up to 500 km, the default radius of the events API', () => {
    expect(EVENT_SIGHT_RADIUS_KM).toBe(500);
    // Points on the same meridian: one degree of latitude is about 111.19 km.
    const edge = { latitude: BARCELONA.latitude + 4.49, longitude: BARCELONA.longitude };
    const beyond = { latitude: BARCELONA.latitude + 4.51, longitude: BARCELONA.longitude };
    expect(distanceKm(BARCELONA, edge)).toBeLessThan(500);
    expect(distanceKm(BARCELONA, beyond)).toBeGreaterThan(500);

    expect(isEventOutOfSight(edge, BARCELONA)).toBe(false);
    expect(isEventOutOfSight(beyond, BARCELONA)).toBe(true);
  });
});
