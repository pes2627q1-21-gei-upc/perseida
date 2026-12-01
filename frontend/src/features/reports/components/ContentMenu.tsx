import { DotsThree } from 'phosphor-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';

import { useAnnounceOnIos } from '../../../shared/a11y/useAnnounceOnIos';
import { useTheme } from '../../../shared/theme';
import { GelIconButton, GlassPanel, QuietButton } from '../../../shared/ui';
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
}

/**
 * «Més accions» of a piece of content of someone else (TG-80): a round button that opens a small
 * panel with the only option, «Denunciar», which opens the report dialog. Once the report is
 * accepted the menu says so as an alert, until the person opens it again. The dialog is mounted
 * only while it is open, so a list of many items costs nothing until someone reports one.
 */
export function ContentMenu({ contentType, contentId, reportRequest = 0 }: Props) {
  const { t } = useTranslation();
  const { colors, iconSizes, radii, spacing, typography } = useTheme();
  const [open, setOpen] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [sent, setSent] = useState(false);
  // React: «storing information from previous renders» (no effect, no extra render).
  const [lastRequest, setLastRequest] = useState(reportRequest);
  if (reportRequest !== lastRequest) {
    setLastRequest(reportRequest);
    setOpen(false);
    setReporting(true);
  }
  const sentMessage = t('reports.sent');
  useAnnounceOnIos(sent ? sentMessage : undefined);

  return (
    <View style={[styles.column, { gap: spacing.sm }]}>
      <GelIconButton
        label={t('reports.menu.trigger')}
        icon={<DotsThree size={iconSizes.md} color={colors.gel.text} weight="bold" />}
        onPress={() => {
          setSent(false);
          setOpen((current) => !current);
        }}
      />
      {open && (
        <GlassPanel>
          <View style={{ gap: spacing.sm }}>
            <QuietButton
              label={t('reports.menu.report')}
              onPress={() => {
                setOpen(false);
                setReporting(true);
              }}
            />
            <QuietButton label={t('reports.menu.close')} onPress={() => setOpen(false)} />
          </View>
        </GlassPanel>
      )}
      {sent && (
        <Text
          accessibilityRole="alert"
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
  column: { alignItems: 'flex-start' },
  notice: { borderWidth: 1, overflow: 'hidden' },
});
