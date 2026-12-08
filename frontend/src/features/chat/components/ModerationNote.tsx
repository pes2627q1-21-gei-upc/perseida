import type { TFunction } from 'i18next';
import { Eye, HourglassMedium } from 'phosphor-react-native';
import { useTranslation } from 'react-i18next';
import { type StyleProp, StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { useTheme } from '../../../shared/theme';
import type { ModerationStatus } from '../moderationStatus';

/**
 * What a screen reader says of something of the author not approved yet: its status and that
 * only she sees it (TG-81).
 */
export function moderationNoteLabel(t: TFunction, status: Exclude<ModerationStatus, 'approved'>) {
  return `${t(`moderation.status.${status}`)}. ${t('moderation.onlyYou')}`;
}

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
 * The status of a message or a post of the author while it is moderated (TG-81): an icon and a
 * text, never only colour. Nothing once it is approved.
 */
export function ModerationNote({ status, color, style, hiddenFromScreenReader = false }: Props) {
  const { t } = useTranslation();
  const { iconSizes, spacing, typography } = useTheme();
  if (status === 'approved') return null;
  const Icon = status === 'pending' ? HourglassMedium : Eye;
  return (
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
  );
}

// Stryker disable all
const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  // The text wraps instead of overflowing the bubble when it is enlarged (WCAG 1.4.4).
  text: { flexShrink: 1 },
});
// Stryker restore all
