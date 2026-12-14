import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';

import { type Theme, useTheme } from '../../../shared/theme';
import type { Achievement } from '../api/getMyAchievements';
import { ACHIEVEMENT_CATEGORIES } from '../model/categoryProgress';
import { AchievementTrophy } from './AchievementTrophy';

interface Props {
  achievements: readonly Achievement[];
  onPress: (achievement: Achievement) => void;
}

/** Badges grouped by category, in the order of the app and, inside each one, by position. */
export function AchievementGroups({ achievements, onPress }: Props) {
  const { t } = useTranslation();
  const styles = createStyles(useTheme());

  return (
    <View style={styles.list}>
      {ACHIEVEMENT_CATEGORIES.map((category) => {
        const ofCategory = achievements
          .filter((item) => item.category === category)
          .sort((a, b) => a.position - b.position);
        if (ofCategory.length === 0) return null;
        return (
          <View key={category} style={styles.group}>
            <Text accessibilityRole="header" style={styles.category}>
              {t(`achievements.category.${category}`)}
            </Text>
            {ofCategory.map((achievement) => (
              <AchievementTrophy
                key={achievement.code}
                achievement={achievement}
                onPress={onPress}
              />
            ))}
          </View>
        );
      })}
    </View>
  );
}

// Purely visual styles from theme tokens, left out of mutation testing (convencions/testing.md).
// Stryker disable all
function createStyles({ colors, spacing, typography }: Theme) {
  return StyleSheet.create({
    list: { gap: spacing.lg },
    group: { gap: spacing.sm },
    category: { ...typography.bodyStrong, color: colors.text.primary },
  });
}
// Stryker restore all
