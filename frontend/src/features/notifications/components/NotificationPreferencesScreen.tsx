import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BackHandler, Platform, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { errorMessage } from '../../../shared/errors';
import { useBrowserLeaveGuard } from '../../../shared/navigation/useBrowserLeaveGuard';
import { readingMaxWidth, type Theme, useTheme } from '../../../shared/theme';
import {
  ConfirmDialog,
  GelButton,
  GelChip,
  GlassPanel,
  SkyBackground,
  TopBar,
} from '../../../shared/ui';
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

/** Back to the profile, where the screen is opened from. */
function useLeave() {
  const router = useRouter();
  return useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/profile');
  }, [router]);
}

function PreferencesBar({
  onBack,
  onLayout,
}: {
  onBack: () => void;
  onLayout?: (bottom: number) => void;
}) {
  const { t } = useTranslation();
  return (
    <TopBar
      title={t('notifications.title')}
      testID="notification-preferences-top-bar"
      onBack={onBack}
      onLayout={onLayout}
    />
  );
}

/** Notification preferences (TG-74): loads them and shows the form once they are there. */
export function NotificationPreferencesScreen() {
  const { data, isPending, isError, error, refetch } = useNotificationPreferences();
  const leave = useLeave();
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
  return (
    <SkyBackground>
      {/* The form has its own bar, which asks before losing changes. */}
      {data === undefined && <PreferencesBar onBack={leave} />}
      {content}
    </SkyBackground>
  );
}

function PreferencesForm({ saved }: { saved: NotificationPreferences }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const styles = createStyles(theme);
  const tabBarInset = useTabBarInset();
  const save = useSaveNotificationPreferences();
  const [draft, setDraft] = useState(saved);
  const [barBottom, setBarBottom] = useState(0);
  const [asking, setAsking] = useState(false);
  const leave = useLeave();
  const changed = hasUnsavedChanges(saved, draft);

  const goBackRef = useRef<() => void>(() => {});
  const release = useBrowserLeaveGuard(changed, () => goBackRef.current());

  const goBack = useCallback(() => {
    // The changes are already on their way: «leave without saving» could not stop them, and
    // the screen leaves by itself once they are saved.
    if (save.isPending) return;
    if (changed) setAsking(true);
    else release(leave);
  }, [changed, leave, release, save.isPending]);

  useEffect(() => {
    goBackRef.current = goBack;
  }, [goBack]);

  useFocusEffect(
    useCallback(() => {
      // The browser has no hardware button, and react-native-web logs an error if asked.
      if (Platform.OS === 'web') return undefined;
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        goBack();
        return true;
      });
      return () => subscription.remove();
    }, [goBack]),
  );
  // Events are on while a category is: the API stores no switch of their own.
  const eventsOn = draft.categories.length > 0;
  // The API refuses categories with no lead time (NOTIFICATION_PREFERENCE_LEAD_TIMES_REQUIRED).
  const noLeadTimes = eventsOn && draft.lead_times.length === 0;

  // The saved or failed notice belongs to the last save: any new change clears it. Not while
  // that save is still running: reset() forgets it without cancelling the request.
  function change(next: NotificationPreferences) {
    setDraft(next);
    if (!save.isPending) save.reset();
  }

  function toggleEvents(on: boolean) {
    const leadTimes = draft.lead_times.length > 0 ? draft.lead_times : (['1d'] as const);
    change(
      on
        ? { ...draft, categories: [...CATEGORIES], lead_times: [...leadTimes] }
        : { ...draft, categories: [] },
    );
  }

  // The tabs keep the screen mounted: whatever is left in the draft would still be there.
  function discard() {
    setAsking(false);
    change(saved);
    release(leave);
  }

  function submit() {
    save.mutate(draft, {
      onSuccess: (result) => {
        setDraft(result);
        release(leave);
      },
    });
  }

  return (
    <>
      <PreferencesBar onBack={goBack} onLayout={setBarBottom} />
      <ScrollView
        contentContainerStyle={[
          styles.scroll,
          {
            paddingTop: barBottom + theme.spacing.md,
            paddingBottom: tabBarInset + theme.spacing.lg,
          },
        ]}
      >
        <View style={styles.container}>
          <GlassPanel>
            <View style={styles.section}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>
                {t('notifications.categoriesTitle')}
              </Text>
              <SwitchRow
                disabled={save.isPending}
                label={t('notifications.switches.events')}
                value={eventsOn}
                onChange={toggleEvents}
              />
              {eventsOn && (
                <View testID="event-categories" style={styles.nested}>
                  {CATEGORIES.map((name) => (
                    <SwitchRow
                      disabled={save.isPending}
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
                  disabled={save.isPending}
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
                        disabled={save.isPending}
                        label={t(`notifications.leadTimes.${name}`)}
                        selected={draft.lead_times.includes(name)}
                        onPress={() =>
                          change({ ...draft, lead_times: toggled(draft.lead_times, name) })
                        }
                      />
                    </View>
                  ))}
                </View>
                {noLeadTimes && (
                  <Text style={styles.hint}>{t('notifications.noLeadTimesHint')}</Text>
                )}
              </View>
            </GlassPanel>
          )}

          {save.isError && (
            <Text accessibilityRole="alert" style={styles.error}>
              {errorMessage(t, save.error.code, save.error.retryable)}
            </Text>
          )}
          <GelButton
            label={save.isPending ? t('notifications.saving') : t('notifications.save')}
            disabled={save.isPending || noLeadTimes || !changed}
            onPress={submit}
          />
        </View>
      </ScrollView>
      <ConfirmDialog
        visible={asking}
        title={t('notifications.leave.title')}
        message={t('notifications.leave.message')}
        cancelLabel={t('notifications.leave.keep')}
        confirmLabel={t('notifications.leave.discard')}
        onCancel={() => setAsking(false)}
        onConfirm={discard}
      />
    </>
  );
}

function SwitchRow({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: boolean;
  onChange: (value: boolean) => void;
  disabled: boolean;
}) {
  const theme = useTheme();
  const styles = createStyles(theme);
  const { colors, touch } = theme;
  const slop = Math.ceil((touch.min - SWITCH_HEIGHT) / 2);
  // In the browser hitSlop does nothing and the switch is 20 px high: the row is its <label>,
  // so a click anywhere on it presses the switch, once.
  const asLabel = Platform.OS === 'web' ? { role: 'label' as never } : null;
  return (
    <View {...asLabel} style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Switch
        accessibilityLabel={label}
        // The iOS switch does not announce `disabled` by itself.
        accessibilityState={{ checked: value, disabled }}
        disabled={disabled}
        value={value}
        onValueChange={onChange}
        hitSlop={{ top: slop, bottom: slop }}
        trackColor={{ false: colors.switchOff.track, true: colors.gel.body[0] }}
        thumbColor={value ? colors.gel.text : colors.switchOff.thumb}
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
    nested: { gap: spacing.sm, paddingLeft: spacing.lg, paddingRight: spacing.lg },
    hint: { ...typography.caption, color: colors.text.secondary },
    error: { ...typography.body, color: colors.text.primary, textAlign: 'center' },
  });
}
// Stryker restore all
