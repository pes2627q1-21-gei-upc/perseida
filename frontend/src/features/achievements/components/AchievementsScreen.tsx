import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { readingMaxWidth, type Theme, useTheme } from '../../../shared/theme';
import { GelButton, SkyBackground } from '../../../shared/ui';
import { useTabBarInset } from '../../navigation/useTabBarInset';
import { AchievementProgressSection } from './AchievementProgressSection';
import { AchievementsSection } from './AchievementsSection';

/**
 * The «Fites» tab (TG-861): the way to the question of the day, the next achievement of each
 * category and all the badges.
 */
export function AchievementsScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const styles = createStyles(theme);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const tabBarInset = useTabBarInset();

  return (
    <SkyBackground>
      <ScrollView
        contentContainerStyle={[
          styles.scroll,
          {
            // Stryker disable next-line ArithmeticOperator: visual spacing under the status bar.
            paddingTop: insets.top + theme.spacing.lg,
            paddingBottom: tabBarInset + theme.spacing.lg,
          },
        ]}
        // Stryker disable next-line BooleanLiteral: visual only.
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.container}>
          <Text accessibilityRole="header" style={styles.screenTitle}>
            {t('achievements.screenTitle')}
          </Text>
          <GelButton
            testID="achievements-quiz"
            label={t('achievements.quizButton')}
            onPress={() => router.push('/quiz')}
          />
          <AchievementProgressSection />
          <AchievementsSection />
        </View>
      </ScrollView>
    </SkyBackground>
  );
}

// Purely visual styles from theme tokens, left out of mutation testing (convencions/testing.md).
// Stryker disable all
function createStyles({ colors, spacing, typography }: Theme) {
  return StyleSheet.create({
    scroll: { alignItems: 'center', paddingHorizontal: spacing.md },
    container: { width: '100%', maxWidth: readingMaxWidth, gap: spacing.md },
    screenTitle: { ...typography.headline, color: colors.text.primary, alignSelf: 'center' },
  });
}
// Stryker restore all
