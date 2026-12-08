import { eclipseIcon } from './eclipseIcon';

describe('eclipseIcon', () => {
  it.each([
    ['solar', 'total', 'Circle', 'fill'],
    ['solar', 'annular', 'Circle', 'regular'],
    ['solar', 'partial', 'CircleHalfTilt', 'regular'],
    ['solar', 'hybrid', 'SunDim', 'duotone'],
    ['lunar', 'total', 'Moon', 'fill'],
    ['lunar', 'partial', 'CircleHalfTilt', 'duotone'],
    ['lunar', 'penumbral', 'Moon', 'duotone'],
  ] as const)('maps %s %s to %s (%s)', (category, type, icon, weight) => {
    expect(eclipseIcon(category, type)).toEqual({
      icon,
      weight,
      nameKey: `events.details.eclipse.${category}.${type}`,
    });
  });

  it('reads the type of the lunar API, which starts with a capital', () => {
    expect(eclipseIcon('lunar', 'Penumbral')).toMatchObject({ icon: 'Moon', weight: 'duotone' });
  });

  it('falls back to the Sun for an unknown solar type', () => {
    expect(eclipseIcon('solar', 'weird')).toEqual({
      icon: 'Sun',
      weight: 'regular',
      nameKey: 'events.details.eclipse.unknown',
    });
  });

  it('falls back to the Moon for an unknown lunar type, and for a type of the other body', () => {
    expect(eclipseIcon('lunar', 'weird')).toMatchObject({ icon: 'Moon', weight: 'regular' });
    expect(eclipseIcon('lunar', 'annular')).toMatchObject({
      icon: 'Moon',
      nameKey: 'events.details.eclipse.unknown',
    });
  });
});
