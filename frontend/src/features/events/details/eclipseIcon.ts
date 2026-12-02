// Phosphor has no eclipse icon: the types are told apart by icon and weight, and the screen
// always writes the name next to it (never the icon alone).
export type EclipseIconName = 'Circle' | 'CircleHalfTilt' | 'SunDim' | 'Moon' | 'Sun';
export type EclipseIconWeight = 'regular' | 'fill' | 'duotone';

export interface EclipseIcon {
  icon: EclipseIconName;
  weight: EclipseIconWeight;
  /** i18n key of the name of the type. */
  nameKey: string;
}

const ICONS: Record<string, Pick<EclipseIcon, 'icon' | 'weight'>> = {
  'solar.total': { icon: 'Circle', weight: 'fill' },
  'solar.annular': { icon: 'Circle', weight: 'regular' },
  'solar.partial': { icon: 'CircleHalfTilt', weight: 'regular' },
  'solar.hybrid': { icon: 'SunDim', weight: 'duotone' },
  'lunar.total': { icon: 'Moon', weight: 'fill' },
  'lunar.partial': { icon: 'CircleHalfTilt', weight: 'duotone' },
  'lunar.penumbral': { icon: 'Moon', weight: 'duotone' },
};

/** Icon and name of an eclipse type; the lunar API writes it with a capital («Total»). */
export function eclipseIcon(category: 'solar' | 'lunar', type: string): EclipseIcon {
  const key = `${category}.${type.toLowerCase()}`;
  const known = ICONS[key];
  if (known) return { ...known, nameKey: `events.details.eclipse.${key}` };
  return {
    icon: category === 'solar' ? 'Sun' : 'Moon',
    weight: 'regular',
    nameKey: 'events.details.eclipse.unknown',
  };
}
