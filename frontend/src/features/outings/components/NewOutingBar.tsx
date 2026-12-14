import { Plus } from 'phosphor-react-native';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../../../shared/theme';
import { GlassPanel } from '../../../shared/ui';

/** Heads the list of outings (TG-868): the whole bar is the button to create a new one. */
export function NewOutingBar({ onPress }: { onPress: () => void }) {
  const { t } = useTranslation();
  const { colors, iconSizes, radii, spacing, touch, typography } = useTheme();
  const label = t('outings.new');

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
    >
      <GlassPanel action>
        <View style={[styles.row, { gap: spacing.md }]}>
          <Text style={[typography.title, styles.label, { color: colors.text.primary }]}>
            {label}
          </Text>
          {/* Decorative: the bar is the button, this circle only draws the +. */}
          <View
            style={[
              styles.circle,
              {
                width: touch.min,
                height: touch.min,
                borderRadius: radii.pill,
                backgroundColor: colors.gel.body[0],
              },
            ]}
          >
            <Plus size={iconSizes.md} color={colors.gel.text} />
          </View>
        </View>
      </GlassPanel>
    </Pressable>
  );
}

// Stryker disable all: layout only.
const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  label: { flex: 1 },
  circle: { alignItems: 'center', justifyContent: 'center' },
});
// Stryker restore all
