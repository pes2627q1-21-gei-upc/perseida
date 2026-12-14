import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { UpdatedAt } from '../../../shared/offline/UpdatedAt';
import { readingMaxWidth, type Theme, useTheme } from '../../../shared/theme';
import { GlassPanel, SkyBackground, TopBar } from '../../../shared/ui';
import { useMyAchievements } from '../hooks/useMyAchievements';
import { AchievementGroups } from './AchievementGroups';
import { AchievementsQueryPanel } from './AchievementsQueryPanel';

/** The badges still to unlock, opened with «Veure més» from the «Fites» tab (TG-861). */
export function LockedAchievementsScreen({ onBack }: { onBack: () => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const styles = createStyles(theme);
  const insets = useSafeAreaInsets();
  const [barBottom, setBarBottom] = useState(0);
  const query = useMyAchievements();
  const { data, dataUpdatedAt } = query;
  return (
    <SkyBackground>
      <TopBar
        title={t('achievements.locked.title')}
        testID="locked-achievements-top-bar"
        onBack={onBack}
        onLayout={setBarBottom}
      />
      <View style={[styles.fill, { paddingTop: barBottom }]}>
        <ScrollView
          contentContainerStyle={[
            styles.scroll,
            { paddingBottom: insets.bottom + theme.spacing.lg },
          ]}
        >
          {data && <UpdatedAt at={dataUpdatedAt} />}
          <AchievementsQueryPanel query={query}>
            {(achievements) => {
              const locked = achievements.filter((item) => !item.unlocked);
              return (
                <GlassPanel>
                  {locked.length > 0 ? (
                    // A locked badge cannot be pressed.
                    <AchievementGroups achievements={locked} onPress={() => undefined} />
                  ) : (
                    <Text style={styles.none}>{t('achievements.locked.none')}</Text>
                  )}
                </GlassPanel>
              );
            }}
          </AchievementsQueryPanel>
        </ScrollView>
      </View>
    </SkyBackground>
  );
}

// Purely visual styles from theme tokens, left out of mutation testing (convencions/testing.md).
// Stryker disable all
function createStyles({ colors, spacing, typography }: Theme) {
  return StyleSheet.create({
    fill: { flex: 1 },
    scroll: {
      width: '100%',
      alignSelf: 'center',
      maxWidth: readingMaxWidth,
      gap: spacing.md,
      paddingHorizontal: spacing.md,
      paddingTop: spacing.md,
    },
    none: { ...typography.body, color: colors.text.primary },
  });
}
// Stryker restore all
