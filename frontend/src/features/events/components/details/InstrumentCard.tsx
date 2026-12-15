import type { Icon, IconWeight } from 'phosphor-react-native';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { type Theme, useTheme } from '../../../../shared/theme';
import { DASH } from '../../details/formatters';
import { FlatGlass } from './FlatGlass';

export interface InstrumentCardProps {
  label: string;
  /** Already formatted for the language. `null` when the backend has no value. */
  valueText: string | null;
  unitText: string | null;
  /** A second line under the reading (what the figure is not, the family of a rocket); the a11yLabel already says it. */
  caption?: string | null;
  /** What the screen reader says for the whole card, e.g. "Distància: 384.400 quilòmetres". */
  a11yLabel: string;
  icon?: Icon;
  iconWeight?: IconWeight;
  /** The star of its group: bigger figure, and room for an accessory such as the phase disc. */
  featured?: boolean;
  accessory?: ReactNode;
}

/**
 * One reading of an instrument: a big figure with its unit and a label, on flat glass. The
 * card is a single element for the screen reader, with the label it is given; what is drawn
 * inside is hidden so it is not read twice (and the dash is never read as "dash").
 */
export function InstrumentCard({
  label,
  valueText,
  unitText,
  caption = null,
  a11yLabel,
  icon: IconComponent,
  iconWeight = 'regular',
  featured = false,
  accessory,
}: InstrumentCardProps) {
  const theme = useTheme();
  const styles = createStyles(theme);
  const missing = valueText === null;

  return (
    <FlatGlass accessible accessibilityLabel={a11yLabel} style={styles.fill}>
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={styles.content}
      >
        {accessory}
        <View style={styles.body}>
          <View style={styles.head}>
            {IconComponent && (
              <View testID="instrument-icon" style={styles.tile}>
                <IconComponent
                  size={theme.iconSizes.sm}
                  weight={iconWeight}
                  color={theme.colors.text.secondary}
                />
              </View>
            )}
            <Text style={styles.label}>{label}</Text>
          </View>
          <View style={styles.reading}>
            <Text style={[featured ? styles.display : styles.value, missing && styles.missing]}>
              {missing ? DASH : valueText}
            </Text>
            {!missing && unitText !== null && <Text style={styles.unit}>{unitText}</Text>}
          </View>
          {caption !== null && (
            <Text testID="instrument-caption" style={styles.caption}>
              {caption}
            </Text>
          )}
        </View>
      </View>
    </FlatGlass>
  );
}

// Purely visual styles from theme tokens, left out of mutation testing (convencions/testing.md).
// Stryker disable all
function createStyles({ colors, radii, spacing, typography, iconSizes }: Theme) {
  const figure = {
    color: colors.text.primary,
    fontVariant: ['tabular-nums' as const],
    wordBreak: 'break-word' as const,
  };
  return StyleSheet.create({
    fill: { flexGrow: 1 },
    content: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    // minWidth 0: a cell can shrink under its longest word, which then breaks instead of being cut.
    body: { flex: 1, minWidth: 0, gap: spacing.sm },
    head: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    tile: {
      alignItems: 'center',
      justifyContent: 'center',
      width: iconSizes.lg,
      height: iconSizes.lg,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: colors.surface.glassBorder,
      backgroundColor: colors.surface.onGlass,
    },
    label: { ...typography.caption, flexShrink: 1, color: colors.text.secondary },
    // Value and unit on one baseline; they wrap one under the other when the text is huge.
    reading: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'baseline',
      columnGap: spacing.xs,
    },
    value: { ...typography.headline, ...figure },
    display: { ...typography.display, ...figure },
    missing: { color: colors.text.secondary },
    caption: { ...typography.caption, color: colors.text.secondary },
    unit: { ...typography.bodyStrong, color: colors.text.secondary },
  });
}
// Stryker restore all
