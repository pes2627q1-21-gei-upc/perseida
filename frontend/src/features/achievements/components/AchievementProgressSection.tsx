import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../../../shared/theme';
import { useMyAchievements } from '../hooks/useMyAchievements';
import { categoryProgress } from '../model/categoryProgress';
import { AchievementCategoryCard } from './AchievementCategoryCard';
import { AchievementsQueryPanel } from './AchievementsQueryPanel';

/**
 * Progress towards the next achievement of each category, on the «Fites» tab (TG-57, TG-861).
 * It only reads the achievements; it never records activity.
 */
export function AchievementProgressSection() {
  const { t } = useTranslation();
  const { colors, spacing, typography } = useTheme();
  const query = useMyAchievements();
  return (
    <View style={[styles.section, { gap: spacing.md }]}>
      <Text
        accessibilityRole="header"
        style={[typography.title, styles.title, { color: colors.text.primary }]}
      >
        {t('achievements.title')}
      </Text>
      <AchievementsQueryPanel query={query}>
        {(achievements) =>
          categoryProgress(achievements).map((entry) => (
            <AchievementCategoryCard key={entry.category} entry={entry} />
          ))
        }
      </AchievementsQueryPanel>
    </View>
  );
}

// Stryker disable all: layout only.
const styles = StyleSheet.create({
  section: { width: '100%' },
  title: { alignSelf: 'flex-start' },
});
// Stryker restore all
