import type { TFunction } from 'i18next';
import { Eye, HourglassMedium, Prohibit } from 'phosphor-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type StyleProp, StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { useAnnounceOnIos } from '../a11y/useAnnounceOnIos';
import { useTheme } from '../theme';
import type { ModerationStatus } from './moderationStatus';

/**
 * What a screen reader says of something of the author that is not approved: its status and that
 * only she sees it (TG-81), for good if it was rejected (TG-812).
 */
export function moderationNoteLabel(t: TFunction, status: Exclude<ModerationStatus, 'approved'>) {
  const onlyYou = status === 'rejected' ? 'moderation.onlyYouRejected' : 'moderation.onlyYou';
  return `${t(`moderation.status.${status}`)}. ${t(onlyYou)}`;
}

const ICONS = { pending: HourglassMedium, in_review: Eye, rejected: Prohibit };

interface Props {
  status: ModerationStatus;
  /** Secondary text of the surface it sits on: it is a status, not an error. */
  color: string;
  style?: StyleProp<ViewStyle>;
  /**
   * Inside something read as one element, such as a bubble whose label already says the status:
   * the note is not read again (the same as `ContentMenu`).
   */
  hiddenFromScreenReader?: boolean;
}

/**
 * Says to a screen reader that something of the author went to review or was rejected while it
 * was on screen (WCAG 4.1.3, TG-81, TG-812): each time it is a new announcement, with its own key.
 * What is already so when it appears is not said, nor being approved: that is the usual end, in
 * under a second for every message, and would be noise. Android and the web read the live region
 * by themselves; iOS needs an explicit announcement.
 */
function useReviewAnnouncement(status: ModerationStatus) {
  const { t } = useTranslation();
  // The status of the previous render (React: «storing information from previous renders»).
  const [previous, setPrevious] = useState(status);
  const [announcement, setAnnouncement] = useState<{ key: number; text: string }>();
  if (previous !== status) {
    setPrevious(status);
    if (status === 'in_review' || status === 'rejected') {
      setAnnouncement({
        key: (announcement?.key ?? 0) + 1,
        text: moderationNoteLabel(t, status),
      });
    }
  }
  useAnnounceOnIos(announcement?.text);
  return announcement;
}

/**
 * The status of a message or a post of the author while it is moderated, or once rejected (TG-81,
 * TG-812): an icon and a text, never only colour. Nothing once it is approved.
 */
export function ModerationNote({ status, color, style, hiddenFromScreenReader = false }: Props) {
  const { t } = useTranslation();
  const { iconSizes, spacing, typography } = useTheme();
  const announcement = useReviewAnnouncement(status);
  if (status === 'approved') return null;
  const Icon = ICONS[status] ?? Eye;
  return (
    <>
      {announcement && (
        // Outside the note, which a bubble hides from the screen reader.
        <Text key={announcement.key} accessibilityLiveRegion="polite" style={styles.offscreen}>
          {announcement.text}
        </Text>
      )}
      <View
        accessible={!hiddenFromScreenReader}
        accessibilityLabel={hiddenFromScreenReader ? undefined : moderationNoteLabel(t, status)}
        accessibilityElementsHidden={hiddenFromScreenReader}
        importantForAccessibility={hiddenFromScreenReader ? 'no-hide-descendants' : 'auto'}
        // Stryker disable next-line ArrayDeclaration,ObjectLiteral: layout of the note, visual only.
        style={[styles.row, { gap: spacing.xs }, style]}
      >
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Icon size={iconSizes.sm} color={color} weight="regular" />
        </View>
        {/* Stryker disable next-line ArrayDeclaration,ObjectLiteral: look of the text, visual only. */}
        <Text style={[typography.caption, styles.text, { color }]}>
          {t(`moderation.status.${status}`)}
        </Text>
      </View>
    </>
  );
}

// Stryker disable all
const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  // The text wraps instead of overflowing the bubble when it is enlarged (WCAG 1.4.4).
  text: { flexShrink: 1 },
  // Read by a screen reader, not seen.
  offscreen: { position: 'absolute', top: 0, left: 0, width: 1, height: 1, overflow: 'hidden' },
});
// Stryker restore all
