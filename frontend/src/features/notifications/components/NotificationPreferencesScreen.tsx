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

const CATEGORIES = ['lunar', 'solar', 'meteor_shower', 'launch'] as const;
const LEAD_TIMES = ['1h', '1d', '7d'] as const;
const NOTICES = [
  ['newFollowers', 'new_followers'],
  ['photoVotes', 'photo_votes'],
  ['dailyImage', 'daily_image'],
  ['directMessages', 'direct_messages'],
] as const;
// Height of the native switch of iOS; the hitSlop makes up the rest of the touch target.
const SWITCH_HEIGHT = 31;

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
  // Events are on while a category is: the API stores no switch of their own.
  const eventsOn = draft.categories.length > 0;
  // The API refuses categories with no lead time (NOTIFICATION_PREFERENCE_LEAD_TIMES_REQUIRED).
  const noLeadTimes = eventsOn && draft.lead_times.length === 0;

  // The saved or failed notice belongs to the last save: any new change clears it.
  function change(next: NotificationPreferences) {
    setDraft(next);
    save.reset();
  }

  function toggleEvents(on: boolean) {
    const leadTimes = draft.lead_times.length > 0 ? draft.lead_times : (['1d'] as const);
    change(
      on
        ? { ...draft, categories: [...CATEGORIES], lead_times: [...leadTimes] }
        : { ...draft, categories: [] },
    );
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
            <SwitchRow
              label={t('notifications.switches.events')}
              value={eventsOn}
              onChange={toggleEvents}
            />
            {eventsOn && (
              <View style={styles.nested}>
                {CATEGORIES.map((name) => (
                  <SwitchRow
                    key={name}
                    label={t(`notifications.categories.${name}`)}
                    value={draft.categories.includes(name)}
                    onChange={() =>
                      change({ ...draft, categories: toggled(draft.categories, name) })
                    }
                  />
                ))}
              </View>
            )}
            {NOTICES.map(([name, field]) => (
              <SwitchRow
                key={name}
                label={t(`notifications.switches.${name}`)}
                value={draft[field] ?? true}
                onChange={(on) => change({ ...draft, [field]: on })}
              />
            ))}
          </View>
        </GlassPanel>

        {eventsOn && (
          <GlassPanel>
            <View style={styles.section}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>
                {t('notifications.leadTimesTitle')}
              </Text>
              <View style={styles.chips}>
                {LEAD_TIMES.map((name) => (
                  <View key={name} testID={`lead-time-${name}`} style={styles.chip}>
                    <GelChip
                      label={t(`notifications.leadTimes.${name}`)}
                      selected={draft.lead_times.includes(name)}
                      onPress={() =>
                        change({ ...draft, lead_times: toggled(draft.lead_times, name) })
                      }
                    />
                  </View>
                ))}
              </View>
              {noLeadTimes && <Text style={styles.hint}>{t('notifications.noLeadTimesHint')}</Text>}
            </View>
          </GlassPanel>
        )}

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

function SwitchRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  const theme = useTheme();
  const styles = createStyles(theme);
  const { colors, touch } = theme;
  const slop = Math.ceil((touch.min - SWITCH_HEIGHT) / 2);
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Switch
        accessibilityLabel={label}
        accessibilityState={{ checked: value }}
        value={value}
        onValueChange={onChange}
        hitSlop={{ top: slop, bottom: slop }}
        trackColor={{ false: colors.text.secondary, true: colors.gel.body[0] }}
        // Off, the solid glass reads on the text.secondary track (as in EventsScreen).
        thumbColor={value ? colors.gel.text : colors.surface.glassSolid}
        // Only react-native-web reads it, for the thumb that is on; not in the types of RN.
        {...{ activeThumbColor: colors.gel.text }}
      />
    </View>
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
    chips: { flexDirection: 'row', gap: spacing.sm },
    chip: { flex: 1 },
    nested: { gap: spacing.sm, paddingLeft: spacing.lg },
    hint: { ...typography.caption, color: colors.text.secondary },
    error: { ...typography.body, color: colors.text.primary, textAlign: 'center' },
    saved: { ...typography.body, color: colors.text.primary, textAlign: 'center' },
  });
}
// Stryker restore all
