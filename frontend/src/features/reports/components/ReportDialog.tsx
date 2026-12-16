import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { useAnnounceOnIos } from '../../../shared/a11y/useAnnounceOnIos';
import { errorMessage } from '../../../shared/errors';
import { useTheme } from '../../../shared/theme';
import { ConfirmDialog, GelChip } from '../../../shared/ui';
import type { ReportReason, ReportedContentType } from '../api/reports';
import { useReportContent } from '../hooks/useReportContent';

/** Same limit as the API; the server stays the real check. */
export const REPORT_DETAILS_MAX_LENGTH = 500;

/** In the order the person sees them. */
const REASONS: readonly ReportReason[] = ['spam', 'harassment', 'offensive', 'other'];

interface Props {
  contentType: ReportedContentType;
  contentId: string;
  /** Cancel, the back button of the system, Escape, and after a report that was accepted. */
  onClose: () => void;
  /** The server accepted the report; called just before `onClose`. */
  onReported?: () => void;
}

/**
 * Asks why a piece of content is reported (TG-80): one reason, chosen by the person, and an
 * optional text. A refusal is said inside the dialog, which stays open with what was chosen.
 * The parent mounts it only while it is open.
 */
export function ReportDialog({ contentType, contentId, onClose, onReported }: Props) {
  const { t } = useTranslation();
  const { colors, radii, spacing, touch, typography } = useTheme();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');
  const [focused, setFocused] = useState(false);
  const report = useReportContent();
  const error = report.error
    ? errorMessage(t, report.error.code, report.error.retryable)
    : undefined;
  // `alert` only speaks on the web: Android needs a live region and iOS an announcement.
  useAnnounceOnIos(error);

  function send() {
    if (reason === null || report.isPending) return;
    const text = details.trim();
    report.mutate(
      { contentType, contentId, reason, ...(text === '' ? {} : { details: text }) },
      {
        onSuccess: () => {
          onReported?.();
          onClose();
        },
      },
    );
  }

  return (
    <ConfirmDialog
      visible
      title={t('reports.dialog.title')}
      message={t('reports.dialog.message')}
      confirmLabel={t('reports.dialog.confirm')}
      cancelLabel={t('reports.dialog.cancel')}
      confirmDisabled={reason === null}
      busy={report.isPending}
      onConfirm={send}
      onCancel={onClose}
    >
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={t('reports.dialog.reasonsLabel')}
        style={[styles.chips, { gap: spacing.sm }]}
      >
        {REASONS.map((each) => (
          <GelChip
            key={each}
            label={t(`admin.reports.reason.${each}`)}
            selected={reason === each}
            role="radio"
            onPress={() => setReason(each)}
          />
        ))}
      </View>
      <View style={{ gap: spacing.xs }}>
        <Text style={[typography.caption, { color: colors.text.secondary }]}>
          {t('reports.dialog.details')}
        </Text>
        <TextInput
          accessibilityLabel={t('reports.dialog.details')}
          multiline
          textAlignVertical="top"
          maxLength={REPORT_DETAILS_MAX_LENGTH}
          value={details}
          onChangeText={setDetails}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={[
            typography.body,
            {
              minHeight: touch.min * 2,
              padding: spacing.md,
              borderRadius: radii.md,
              color: colors.text.primary,
              backgroundColor: colors.surface.onGlass,
              borderColor: focused ? colors.focusRing : colors.surface.glassBorder,
              borderWidth: focused ? 2 : 1,
            },
          ]}
        />
      </View>
      {error && (
        <Text
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          style={[typography.body, { color: colors.state.danger }]}
        >
          {error}
        </Text>
      )}
    </ConfirmDialog>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap' },
});
