import { Plus } from 'phosphor-react-native';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { type Theme, useTheme } from '../../../shared/theme';
import { GlassPanel } from '../../../shared/ui';

/** Heads the list of outings (TG-868): the whole bar is the button to create a new one. */
export function NewOutingBar({ onPress }: { onPress: () => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const styles = createStyles(theme);
  const label = t('outings.new');

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      // Stryker disable next-line all: visual only, the press feedback.
      style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
    >
      <GlassPanel action>
        <View style={styles.row}>
          <Text style={styles.label}>{label}</Text>
          {/* Decorative: the bar is the button, this circle only draws the +. */}
          <View style={styles.circle}>
            <Plus size={theme.iconSizes.md} color={theme.colors.gel.text} weight="bold" />
          </View>
        </View>
      </GlassPanel>
    </Pressable>
  );
}

// Purely visual styles, left out of mutation testing on purpose (convencions/testing.md).
// Stryker disable all
function createStyles({ colors, radii, spacing, touch, typography }: Theme) {
  return StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    label: { ...typography.title, flex: 1, color: colors.text.primary },
    circle: {
      width: touch.min,
      height: touch.min,
      borderRadius: radii.pill,
      backgroundColor: colors.gel.body[0],
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
}
// Stryker restore all
