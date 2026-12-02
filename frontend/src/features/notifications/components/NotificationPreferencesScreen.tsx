import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { errorMessage } from '../../../shared/errors';
import { readingMaxWidth, type Theme, useTheme } from '../../../shared/theme';
import { GelButton, GelChip, GlassPanel, SkyBackground } from '../../../shared/ui';
import { useTabBarInset } from '../../navigation/useTabBarInset';
import type { NotificationPreferences } from '../api/notificationPreferences';
import { useNotificationPreferences } from '../hooks/useNotificationPreferences';
import { useSaveNotificationPreferences } from '../hooks/useSaveNotificationPreferences';
import { hasUnsavedChanges } from '../preferenceDraft';
import { NotificationPreferencesStatus } from './NotificationPreferencesStatus';
import { ProximityField } from './ProximityField';

const CATEGORIES = ['lunar', 'solar', 'meteor_shower', 'launch'] as const;
const LEAD_TIMES = ['1h', '1d', '7d'] as const;

/** Adds the item when it is missing and removes it when it is there. */
const toggled = <T extends string>(list: T[], item: T): T[] =>
  list.includes(item) ? list.filter((it) => it !== item) : [...list, item];

/** Notification preferences (TG-74): loads them and shows the form once they are there. */
export function NotificationPreferencesScreen() {
  const { data, isPending, isError, error, refetch } = useNotificationPreferences();
  let content;
  if (isError) {
    content = (
      <NotificationPreferencesStatus
        state="error"
        code={error.code}
        onRetry={error.retryable ? () => void refetch() : undefined}
      />
    );
  } else if (isPending) {
    content = <NotificationPreferencesStatus state="loading" />;
  } else {
    content = <PreferencesForm saved={data} />;
  }
  return <SkyBackground>{content}</SkyBackground>;
}

function PreferencesForm({ saved }: { saved: NotificationPreferences }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const styles = createStyles(theme);
  const insets = useSafeAreaInsets();
  const tabBarInset = useTabBarInset();
  const save = useSaveNotificationPreferences();
  const [draft, setDraft] = useState(saved);
  const noCategories = draft.categories.length === 0;
  // The API refuses categories with no lead time (NOTIFICATION_PREFERENCE_LEAD_TIMES_REQUIRED).
  const noLeadTimes = !noCategories && draft.lead_times.length === 0;

  // The saved or failed notice belongs to the last save: any new change clears it.
  function change(next: NotificationPreferences) {
    setDraft(next);
    save.reset();
  }

  return (
    <ScrollView
      contentContainerStyle={[
        styles.scroll,
        {
          paddingTop: insets.top + theme.spacing.lg,
          paddingBottom: tabBarInset + theme.spacing.lg,
        },
      ]}
    >
      <View style={styles.container}>
        <Text accessibilityRole="header" style={styles.title}>
          {t('notifications.title')}
        </Text>

        <GlassPanel>
          <View style={styles.section}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>
              {t('notifications.categoriesTitle')}
            </Text>
            {CATEGORIES.map((name) => {
              const on = draft.categories.includes(name);
              const label = t(`notifications.categories.${name}`);
              return (
                <View key={name} style={styles.row}>
                  <Text style={styles.rowLabel}>{label}</Text>
                  <Switch
                    accessibilityLabel={label}
                    accessibilityState={{ checked: on }}
                    value={on}
                    onValueChange={() =>
                      change({ ...draft, categories: toggled(draft.categories, name) })
                    }
                    trackColor={{
                      false: theme.colors.surface.glassBorder,
                      true: theme.colors.brandFill,
                    }}
                    thumbColor={theme.colors.surface.glassSolid}
                    style={{ minHeight: theme.touch.min }}
                  />
                </View>
              );
            })}
          </View>
        </GlassPanel>

        <GlassPanel>
          <View style={styles.section}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>
              {t('notifications.leadTimesTitle')}
            </Text>
            <View style={styles.chips}>
              {LEAD_TIMES.map((name) => (
                <GelChip
                  key={name}
                  label={t(`notifications.leadTimes.${name}`)}
                  selected={draft.lead_times.includes(name)}
                  disabled={noCategories}
                  onPress={() => change({ ...draft, lead_times: toggled(draft.lead_times, name) })}
                />
              ))}
            </View>
            {noCategories && <Text style={styles.hint}>{t('notifications.noCategoriesHint')}</Text>}
            {noLeadTimes && <Text style={styles.hint}>{t('notifications.noLeadTimesHint')}</Text>}
          </View>
        </GlassPanel>

        <GlassPanel>
          <ProximityField
            value={draft.location}
            onChange={(location) => change({ ...draft, location })}
          />
        </GlassPanel>

        {save.isError && (
          <Text accessibilityRole="alert" style={styles.error}>
            {errorMessage(t, save.error.code, save.error.retryable)}
          </Text>
        )}
        {save.isSuccess && (
          <Text accessibilityLiveRegion="polite" style={styles.saved}>
            {t('notifications.saved')}
          </Text>
        )}

        <GelButton
          label={save.isPending ? t('notifications.saving') : t('notifications.save')}
          disabled={save.isPending || noLeadTimes || !hasUnsavedChanges(saved, draft)}
          onPress={() => save.mutate(draft)}
        />
      </View>
    </ScrollView>
  );
}

// Purely visual styles, all from theme tokens (see ProfileScreen).
// Stryker disable all
function createStyles({ colors, spacing, typography, touch }: Theme) {
  return StyleSheet.create({
    scroll: { alignItems: 'center', paddingHorizontal: spacing.md },
    container: { width: '100%', maxWidth: readingMaxWidth, gap: spacing.md },
    title: { ...typography.headline, color: colors.text.primary, alignSelf: 'center' },
    section: { gap: spacing.sm, paddingVertical: spacing.xs },
    sectionTitle: { ...typography.bodyStrong, color: colors.text.primary },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
      minHeight: touch.min,
    },
    rowLabel: { ...typography.body, color: colors.text.primary, flex: 1 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    hint: { ...typography.caption, color: colors.text.secondary },
    error: { ...typography.body, color: colors.text.primary, textAlign: 'center' },
    saved: { ...typography.body, color: colors.text.primary, textAlign: 'center' },
  });
}
// Stryker restore all
