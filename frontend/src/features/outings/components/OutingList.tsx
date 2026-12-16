import { type ReactElement, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AccessibilityInfo,
  ActivityIndicator,
  FlatList,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { errorMessage } from '../../../shared/errors';
import { readingMaxWidth, useTheme } from '../../../shared/theme';
import { GelButton, GlassPanel } from '../../../shared/ui';
import type { Outing } from '../api/outings';
import { formatDateTime } from '../formatOuting';
import { useEventTitle } from '../hooks/useEventTitle';
import { UserName } from '../../profile/components/UserName';

interface Props {
  outings: Outing[];
  /** Accessible name of the list. */
  label: string;
  /** Room at the top for the floating bar of the screen. */
  topInset?: number;
  /** Opens the outing the person taps. */
  onSelect: (id: string) => void;
  /** The end of the list was reached: the next page can be asked for (TG-644). */
  onEndReached?: () => void;
  /** The next page is on its way: a loading indicator closes the list. */
  loadingMore?: boolean;
  /** Code of the error of the next page: the list stays and an error row closes it. */
  loadMoreError?: string;
  /** Asks again for the next page only; not given for final errors (no retry offered). */
  onRetryMore?: () => void;
  /** Who is signed in: their own name is plain text, as there is no profile of their own to visit. */
  currentUserId?: string;
  /** What goes above the outings and scrolls with them (TG-868). */
  header?: ReactElement;
}

/** One outing: title, when it starts and who organises it. It goes on glass, as one button. */
function OutingRow({
  outing,
  isMine,
  onPress,
}: {
  outing: Outing;
  isMine: boolean;
  onPress: () => void;
}) {
  const { t, i18n } = useTranslation();
  const { colors, spacing, typography } = useTheme();
  const when = formatDateTime(outing.starts_at, i18n.language);
  const authorName = outing.author.display_name ?? t('outings.detail.unknownAuthor');
  const eventTitle = useEventTitle(outing.event_id);
  // The title is looked up among the events of the map: if it is not known, only that there is one.
  let event: string | null = null;
  if (outing.event_id) {
    event = eventTitle
      ? `${t('outings.detail.event')}: ${eventTitle}`
      : t('outings.form.linkedEvent');
  }

  return (
    // Stryker disable next-line ObjectLiteral: spacing only.
    <View style={{ gap: spacing.xs }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[outing.title, when, event].filter(Boolean).join(', ')}
        onPress={onPress}
        style={({ pressed }) => [styles.rowButton, { gap: spacing.xs, opacity: pressed ? 0.7 : 1 }]}
      >
        <Text style={[typography.bodyStrong, { color: colors.text.primary }]}>{outing.title}</Text>
        <Text style={[typography.caption, { color: colors.text.secondary }]}>{when}</Text>
        {event ? (
          <Text style={[typography.caption, { color: colors.text.secondary }]}>{event}</Text>
        ) : null}
      </Pressable>
      {/* A link cannot live inside the button of the row (TG-669): it goes below it. */}
      <View
        // Stryker disable next-line ArrayDeclaration,ObjectLiteral: spacing only.
        style={[styles.author, { columnGap: spacing.xs }]}
      >
        <Text style={[typography.caption, { color: colors.text.secondary }]}>
          {t('outings.detail.author')}:
        </Text>
        <UserName
          userId={isMine ? undefined : outing.author.id}
          name={authorName}
          textStyle={[typography.caption, { color: colors.text.secondary }]}
        />
      </View>
    </View>
  );
}

/** List of outings (TG-629): the ones of a person or the ones of an event. */
export function OutingList({
  outings,
  label,
  topInset = 0,
  onSelect,
  onEndReached,
  loadingMore = false,
  loadMoreError,
  onRetryMore,
  currentUserId,
  header,
}: Props) {
  const { t } = useTranslation();
  const { colors, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const moreError = loadMoreError
    ? errorMessage(t, loadMoreError, onRetryMore !== undefined)
    : undefined;

  useEffect(() => {
    // Android reads the live region by itself; iOS needs an explicit announcement.
    if (loadingMore && Platform.OS === 'ios')
      AccessibilityInfo.announceForAccessibility(t('outings.loading'));
  }, [loadingMore, t]);

  return (
    <FlatList
      accessibilityRole="list"
      accessibilityLabel={label}
      data={outings}
      ListHeaderComponent={header}
      keyExtractor={(outing) => outing.id}
      renderItem={({ item }) => (
        <GlassPanel>
          <OutingRow
            outing={item}
            isMine={currentUserId !== undefined && item.author.id === currentUserId}
            onPress={() => onSelect(item.id)}
          />
        </GlassPanel>
      )}
      onEndReached={onEndReached}
      ListFooterComponent={
        <View
          accessibilityLiveRegion="polite"
          style={{ minHeight: spacing.xl, paddingBottom: insets.bottom, justifyContent: 'center' }}
        >
          {loadingMore && (
            <ActivityIndicator
              color={colors.text.primary}
              accessibilityLabel={t('outings.loading')}
            />
          )}
          {moreError && (
            <View style={[styles.moreError, { gap: spacing.sm }]}>
              <Text
                accessibilityRole="alert"
                style={[typography.body, styles.moreErrorText, { color: colors.text.primary }]}
              >
                {moreError}
              </Text>
              {onRetryMore && <GelButton label={t('outings.retry')} onPress={onRetryMore} />}
            </View>
          )}
        </View>
      }
      contentContainerStyle={[
        styles.content,
        {
          maxWidth: readingMaxWidth,
          gap: spacing.md,
          paddingTop: topInset + spacing.md,
          paddingBottom: spacing.md,
          paddingLeft: insets.left + spacing.md,
          paddingRight: insets.right + spacing.md,
        },
      ]}
    />
  );
}

const styles = StyleSheet.create({
  content: { width: '100%', alignSelf: 'center' },
  rowButton: { minHeight: 48, justifyContent: 'center' },
  moreError: { alignItems: 'center' },
  moreErrorText: { textAlign: 'center' },
  // Stryker disable next-line ObjectLiteral,StringLiteral: layout only.
  author: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
});
