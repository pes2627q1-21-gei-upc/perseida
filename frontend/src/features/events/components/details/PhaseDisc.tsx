import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { phaseDiscPath } from '../../details/phaseDisc';
import { radii, spacing, useTheme } from '../../../../shared/theme';

// The disc is drawn on a 100 x 100 box centred on the origin, with room for the rim.
const RADIUS = 46;
const VIEW_BOX = '-50 -50 100 100';
const DEFAULT_SIZE = spacing.xxl * 1.5;

interface Props {
  illuminationPct: number | null;
  waxing: boolean | null;
  size?: number;
  /** Says the phase to the screen reader. Without it the disc is decoration: the figure beside it tells. */
  accessibilityLabel?: string;
}

/**
 * The phase of the Moon as a disc: the lit part in the moon colour of the theme, the dark part
 * a shade of the text colour, a rim around both. The glow around the lit part is the only soft
 * light of the card.
 */
export function PhaseDisc({
  illuminationPct,
  waxing,
  size = DEFAULT_SIZE,
  accessibilityLabel,
}: Props) {
  const { colors } = useTheme();
  const lit = phaseDiscPath(illuminationPct, waxing, RADIUS);
  const a11y = accessibilityLabel
    ? ({ accessible: true, accessibilityRole: 'image', accessibilityLabel } as const)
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
          fill={colors.text.primary}
          fillOpacity={0.22}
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
