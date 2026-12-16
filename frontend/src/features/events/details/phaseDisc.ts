/**
 * Path of the lit part of the Moon, in a disc centred on the origin: draw it in a viewBox such
 * as `-50 -50 100 100`. `null` when nothing is lit or the illumination is unknown. The lit side
 * is the right one when the Moon waxes (or it is not known), the left one when it wanes.
 */
export function phaseDiscPath(
  illuminationPct: number | null,
  waxing: boolean | null,
  radius: number,
): string | null {
  if (illuminationPct === null || Number.isNaN(illuminationPct)) return null;
  const lit = Math.min(100, Math.max(0, illuminationPct)) / 100;
  if (lit === 0) return null;
  const right = waxing !== false;
  const terminatorWidth = Number((radius * Math.abs(1 - 2 * lit)).toFixed(2));
  const limbSweep = right ? 1 : 0;
  const terminatorSweep = lit > 0.5 === right ? 1 : 0;
  return (
    `M 0 -${radius} A ${radius} ${radius} 0 0 ${limbSweep} 0 ${radius} ` +
    `A ${terminatorWidth} ${radius} 0 0 ${terminatorSweep} 0 -${radius} Z`
  );
}
