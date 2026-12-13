import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';

import { UpdatedAt } from '../../../shared/offline/UpdatedAt';
import { type Theme, useTheme } from '../../../shared/theme';
import { GelButton, GlassPanel, StatusPanel } from '../../../shared/ui';
import type { Achievement } from '../api/getMyAchievements';
import { useMyAchievements } from '../hooks/useMyAchievements';
import { AchievementDialog } from './AchievementDialog';
import { AchievementGroups } from './AchievementGroups';

/**
 * The badges of the «Fites» tab (TG-59, TG-861): the ones the user has unlocked, grouped by
 * category, and «Veure més» to see the locked ones on their own view. Pressing a badge opens
 * its window, where it can be shared. It only reads the achievements (TG-58).
 */
export function AchievementsSection({ withViewMore = true }: { withViewMore?: boolean }) {
  const { t } = useTranslation();
  const styles = createStyles(useTheme());
  const router = useRouter();
  const { data, dataUpdatedAt, isLoading, isError, error, refetch } = useMyAchievements();
  const [selected, setSelected] = useState<Achievement | null>(null);
  const texts = {
    loadingLabel: t('achievements.loading'),
    retry: t('achievements.retry'),
    retryHint: t('achievements.retryHint'),
  };

  let content;
  if (isLoading) {
    content = <StatusPanel state="loading" texts={texts} />;
  } else if (isError || !data) {
    const code = error?.code ?? 'INTERNAL_ERROR';
    content = (
      <StatusPanel
        state="error"
        code={code}
        texts={texts}
        onRetry={error?.retryable === false ? undefined : () => void refetch()}
      />
    );
  } else {
    const unlocked = data.filter((item) => item.unlocked);
    content = (
      // On glass, not on the sky: the names stay legible over the orange of the sunset.
      <>
        <GlassPanel>
          {unlocked.length > 0 ? (
            <AchievementGroups achievements={unlocked} onPress={setSelected} />
          ) : (
            <Text style={styles.none}>{t('achievements.gallery.none')}</Text>
          )}
        </GlassPanel>
        {withViewMore && unlocked.length < data.length && (
          <GelButton
            label={t('achievements.gallery.viewMore')}
            accessibilityHint={t('achievements.gallery.viewMoreHint')}
            onPress={() => router.push('/locked-achievements')}
          />
        )}
      </>
    );
  }

  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={styles.title}>
        {t('achievements.gallery.title')}
      </Text>
      {data && <UpdatedAt at={dataUpdatedAt} />}
      {content}
      <AchievementDialog achievement={selected} onClose={() => setSelected(null)} />
    </View>
  );
}

// Purely visual styles from theme tokens, left out of mutation testing (convencions/testing.md).
// Stryker disable all
function createStyles({ colors, spacing, typography }: Theme) {
  return StyleSheet.create({
    section: { width: '100%', gap: spacing.md },
    title: { ...typography.title, alignSelf: 'flex-start', color: colors.text.primary },
    none: { ...typography.body, color: colors.text.primary },
  });
}
// Stryker restore all
