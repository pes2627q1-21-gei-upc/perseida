import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { radii, spacing, useTheme } from '../../../../shared/theme';
import { phaseDiscPath } from '../../details/phaseDisc';

// The disc is drawn on a 100 x 100 box centred on the origin, with room for the rim.
const RADIUS = 46;
const VIEW_BOX = '-50 -50 100 100';
const DEFAULT_SIZE = spacing.xxl * 1.5;

interface Props {
  illuminationPct: number | null;
  waxing: boolean | null;
  size?: number;
  /** An optional more complete label, e.g. one that also includes the illumination. */
  accessibilityLabel?: string;
}

/**
 * The phase of the Moon as a disc: the lit part uses the theme glow and the opaque shadow uses
 * a semantic surface token with at least 3:1 contrast. Waxing or waning is named for screen readers.
 */
export function PhaseDisc({
  illuminationPct,
  waxing,
  size = DEFAULT_SIZE,
  accessibilityLabel,
}: Props) {
  const { colors, name } = useTheme();
  const { t } = useTranslation();
  const lit = phaseDiscPath(illuminationPct, waxing, RADIUS);
  const shadowColor = name === 'dia' ? colors.text.primary : colors.surface.glassSolid;
  const phaseLabel =
    accessibilityLabel ??
    (waxing === null
      ? undefined
      : t(waxing ? 'events.details.phase.waxing' : 'events.details.phase.waning'));
  const a11y = phaseLabel
    ? ({ accessible: true, accessibilityRole: 'image', accessibilityLabel: phaseLabel } as const)
    : ({
        accessibilityElementsHidden: true,
        importantForAccessibility: 'no-hide-descendants',
      } as const);

  return (
    <View
      testID="phase-disc"
      {...a11y}
      style={[
        styles.disc,
        { width: size, height: size },
        lit !== null && { boxShadow: `0 0 ${size / 4}px ${colors.lake.glow}80` },
      ]}
    >
      <Svg width={size} height={size} viewBox={VIEW_BOX}>
        <Circle
          testID="phase-limb"
          cx={0}
          cy={0}
          r={RADIUS}
          fill={shadowColor}
          stroke={colors.text.secondary}
          strokeWidth={2}
        />
        {lit !== null && <Path testID="phase-lit" d={lit} fill={colors.lake.glow} />}
      </Svg>
    </View>
  );
}

// Purely visual styles, left out of mutation testing (convencions/testing.md).
// Stryker disable all
const styles = StyleSheet.create({
  disc: { borderRadius: radii.pill },
});
// Stryker restore all
