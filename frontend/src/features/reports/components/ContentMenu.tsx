import { Flag } from 'phosphor-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';

import { useAnnounceOnIos } from '../../../shared/a11y/useAnnounceOnIos';
import { useTheme } from '../../../shared/theme';
import { ActionIconButton } from '../../../shared/ui';
import type { ReportedContentType } from '../api/reports';
import { ReportDialog } from './ReportDialog';

interface Props {
  contentType: ReportedContentType;
  contentId: string;
  /**
   * Another way to ask for the dialog (long press, a custom action of a screen reader): each
   * time the number grows the dialog opens, and the confirmation still lands in this menu.
   */
  reportRequest?: number;
  /**
   * Hides the «Denunciar» button from the screen reader, which already has another way to
   * report (a custom action of the item). The button stays on the screen to touch.
   */
  hiddenFromScreenReader?: boolean;
}

/**
 * «Denunciar» for a piece of content of someone else (TG-80, TG-929): a compact flag button that
 * opens the report dialog at once. Once the report is accepted it says so in a live region, and
 * the content cannot be reported again from here. The dialog is mounted
 * only while it is open, so a list of many items costs nothing until someone reports one.
 */
export function ContentMenu({
  contentType,
  contentId,
  reportRequest = 0,
  hiddenFromScreenReader = false,
}: Props) {
  const { t } = useTranslation();
  const { colors, iconSizes, radii, spacing, typography } = useTheme();
  const [reporting, setReporting] = useState(false);
  const [sent, setSent] = useState(false);
  // React: «storing information from previous renders» (no effect, no extra render).
  const [lastRequest, setLastRequest] = useState(reportRequest);
  if (reportRequest !== lastRequest) {
    setLastRequest(reportRequest);
    // Once reported, asking again does not open the dialog for the same content.
    if (!sent) setReporting(true);
  }
  const sentMessage = t('reports.sent');
  useAnnounceOnIos(sent ? sentMessage : undefined);

  return (
    <View style={[styles.column, { gap: spacing.sm }]}>
      <View
        accessibilityElementsHidden={hiddenFromScreenReader}
        importantForAccessibility={hiddenFromScreenReader ? 'no-hide-descendants' : 'auto'}
      >
        <ActionIconButton
          label={t('reports.menu.report')}
          icon={<Flag size={iconSizes.sm} color={colors.text.primary} />}
          onPress={() => {
            // Once reported, pressing again neither opens the dialog nor hides the notice.
            if (!sent) setReporting(true);
          }}
        />
      </View>
      {sent && (
        <Text
          accessibilityLiveRegion="polite"
          style={[
            typography.caption,
            styles.notice,
            {
              color: colors.text.primary,
              backgroundColor: colors.surface.glassSolid,
              borderColor: colors.surface.glassBorder,
              borderRadius: radii.md,
              paddingHorizontal: spacing.md,
              paddingVertical: spacing.sm,
            },
          ]}
        >
          {sentMessage}
        </Text>
      )}
      {reporting && (
        <ReportDialog
          contentType={contentType}
          contentId={contentId}
          onClose={() => setReporting(false)}
          onReported={() => setSent(true)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  column: { alignItems: 'flex-end', alignSelf: 'flex-end' },
  notice: { borderWidth: 1, overflow: 'hidden' },
});
