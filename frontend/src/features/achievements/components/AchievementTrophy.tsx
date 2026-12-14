import { LockSimpleIcon } from 'phosphor-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { focusRingShadow, type Theme, touch, useTheme } from '../../../shared/theme';
import type { Achievement } from '../api/getMyAchievements';
import { CATEGORY_ICONS } from './categoryIcons';
import { useAchievementDescription } from './useAchievementDescription';
import { useAchievementName } from './useAchievementName';

interface Props {
  achievement: Achievement;
  /** Only called for an unlocked achievement: a locked one cannot be pressed. */
  onPress: (achievement: Achievement) => void;
}

/**
 * One badge in the list of the «Fites» tab (TG-59, TG-861). Unlocked: the icon of its category
 * with the name, and pressing it opens the description. Locked: a grey padlock with the name,
 * what to do and the progress, and nothing to press; the screen reader says it is locked, so it
 * does not depend on colour alone.
 */
export function AchievementTrophy({ achievement, onPress }: Props) {
  const { t } = useTranslation();
  const theme = useTheme();
  const styles = createStyles(theme);
  const achievementName = useAchievementName();
  const achievementDescription = useAchievementDescription();
  const [focused, setFocused] = useState(false);
  const name = achievementName(achievement);

  if (!achievement.unlocked) {
    const { goal } = achievement;
    const current = Math.min(Math.max(achievement.current, 0), goal);
    const description = achievementDescription(achievement);
    return (
      <View
        accessible
        role="group"
        accessibilityLabel={t('achievements.trophy.locked', { name, description, current, goal })}
        style={styles.row}
      >
        <View style={[styles.circle, styles.circlePending]}>
          <LockSimpleIcon
            size={theme.iconSizes.md}
            color={theme.colors.text.secondary}
            // Stryker disable next-line StringLiteral: icon weight, visual only.
            weight="bold"
          />
        </View>
        <View style={styles.texts}>
          <Text style={styles.name}>{name}</Text>
          <Text style={styles.detail}>{description}</Text>
        </View>
        <Text style={styles.detail}>
          {achievement.category === 'streaks'
            ? t('achievements.progressDays', { current, count: goal })
            : t('achievements.progress', { current, goal })}
        </Text>
      </View>
    );
  }

  const CategoryIcon = CATEGORY_ICONS[achievement.category];

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityHint={t('achievements.trophy.openHint')}
      onPress={() => onPress(achievement)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={styles.row}
    >
      {({ pressed }) => (
        <>
          <View
            testID="achievement-trophy-circle"
            style={[
              styles.circle,
              styles.circleUnlocked,
              pressed && styles.circlePressed,
              // Keyboard focus, visible on the web (WCAG 2.4.7), as in the other fields.
              focused && styles.circleFocused,
            ]}
          >
            <CategoryIcon
              size={theme.iconSizes.md}
              color={theme.colors.brand}
              // Stryker disable next-line StringLiteral: icon weight, visual only.
              weight="fill"
            />
          </View>
          <View style={styles.texts}>
            <Text style={styles.name}>{name}</Text>
          </View>
        </>
      )}
    </Pressable>
  );
}

// Purely visual styles from theme tokens, left out of mutation testing (convencions/testing.md).
// Stryker disable all
function createStyles({ colors, radii, spacing, typography }: Theme) {
  return StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: touch.min },
    circle: {
      alignItems: 'center',
      justifyContent: 'center',
      width: touch.min,
      height: touch.min,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: colors.surface.glassBorder,
    },
    circleUnlocked: { backgroundColor: colors.surface.glassSolid },
    circlePending: { backgroundColor: colors.surface.onGlass },
    circlePressed: { backgroundColor: colors.surface.onGlass },
    circleFocused: { boxShadow: focusRingShadow(colors.focusRing) },
    texts: { flex: 1, gap: 2 },
    name: { ...typography.bodyStrong, color: colors.text.primary },
    detail: { ...typography.caption, color: colors.text.secondary },
  });
}
// Stryker restore all
