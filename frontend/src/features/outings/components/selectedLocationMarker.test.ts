import { colors, duration, touch } from '../../../shared/theme';
import { selectedLocationMarkerCss, selectedLocationMarkerHtml } from './selectedLocationMarker';

describe('selectedLocationMarker', () => {
  it('uses the touch target and theme tokens to draw the animated glass pin', () => {
    const css = selectedLocationMarkerCss(colors.dia, { reduceMotion: false });

    expect(selectedLocationMarkerHtml).toBe(
      '<span class="pm-location-pin" aria-hidden="true"><span class="pm-location-pin__core"></span></span>',
    );
    expect(css).toContain(`.pm-location-marker { width: ${touch.min}px; height: ${touch.min}px;`);
    expect(css).toContain(`top: ${touch.min * 0.08}px`);
    expect(css).toContain(`width: ${touch.min * 0.58}px; height: ${touch.min * 0.58}px`);
    expect(css).toContain(`border: 2px solid ${colors.dia.accentGlow}`);
    expect(css).toContain(`background: ${colors.dia.surface.glassSolid}`);
    expect(css).toContain(
      `animation: pm-location-pin-enter ${duration.base}ms cubic-bezier(0.23, 1, 0.32, 1) both;`,
    );
    expect(css).toContain('@keyframes pm-location-pin-enter');
    expect(css).toContain(
      'to { opacity: 1; transform: translateX(-50%) rotate(-45deg) scale(1); }',
    );
  });

  it('disables the animation and keyframes when reduced motion is enabled', () => {
    const css = selectedLocationMarkerCss(colors.dia, { reduceMotion: true });

    expect(css).toContain('animation: none;');
    expect(css).not.toContain('pm-location-pin-enter');
  });
});
