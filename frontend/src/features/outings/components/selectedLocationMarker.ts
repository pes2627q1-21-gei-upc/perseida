import { duration, touch, type ThemeColors } from '../../../shared/theme';

/** The selected coordinate is visible state, not another map interaction target. */
export const selectedLocationMarkerHtml =
  '<span class="pm-location-pin" aria-hidden="true"><span class="pm-location-pin__core"></span></span>';

/** Theme-aware styles for the small glass pin used by both Leaflet implementations. */
export function selectedLocationMarkerCss(
  colors: ThemeColors,
  { reduceMotion }: { reduceMotion: boolean },
): string {
  const size = touch.min * 0.58;
  const top = touch.min * 0.08;
  const animation = reduceMotion
    ? 'animation: none;'
    : `animation: pm-location-pin-enter ${duration.base}ms cubic-bezier(0.23, 1, 0.32, 1) both;`;
  const keyframes = reduceMotion
    ? ''
    : `@keyframes pm-location-pin-enter {
  from { opacity: 0; transform: translateX(-50%) rotate(-45deg) scale(0.82); }
  to { opacity: 1; transform: translateX(-50%) rotate(-45deg) scale(1); }
}`;

  return `.pm-location-marker { width: ${touch.min}px; height: ${touch.min}px; border: 0; background: transparent; pointer-events: none; }
.pm-location-pin { position: absolute; top: ${top}px; left: 50%; display: flex; width: ${size}px; height: ${size}px; box-sizing: border-box; align-items: center; justify-content: center; border: 2px solid ${colors.accentGlow}; border-radius: 50% 50% 50% 0; background: ${colors.surface.glassSolid}; transform: translateX(-50%) rotate(-45deg); ${animation} }
.pm-location-pin::before { position: absolute; top: 0; left: 8%; right: 8%; height: 44%; border-radius: 0 0 50% 50%; background: linear-gradient(${colors.map.gloss[0]}, ${colors.map.gloss[1]}); content: ''; pointer-events: none; }
.pm-location-pin__core { width: 34%; height: 34%; border-radius: 50%; background: ${colors.accentGlow}; }
${keyframes}`;
}
