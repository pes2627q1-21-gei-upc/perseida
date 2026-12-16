import { useTranslation } from 'react-i18next';
import { Image, Text, View } from 'react-native';

import { type Theme, useTheme } from '../../../shared/theme';
import { QuietButton } from '../../../shared/ui';
import { formatEventDateTime } from '../../events/formatEvent';
import { mediaUrl } from '../../posts/postImage';
import type { Report, ResolvedStatus } from '../api/reports';

interface Props {
  report: Report;
  /** Desktop: the fields go in columns of a list; on a phone they stack as a card. */
  wide: boolean;
  /** A report is being resolved: the buttons are announced as busy and ignore taps. */
  busy: boolean;
  onResolve: (reportId: string, status: ResolvedStatus) => void;
}

/**
 * One report of the queue (TG-80 criteri 5 and 6): type, reason, the details of the reporter,
 * the copy of the reported text (plain text, never HTML), the image of the post if it has one
 * (TG-741) and the date. Only the pending ones can
 * be resolved. A solid surface, not glass: a long list would stack too many blurs.
 */
export function ReportRow({ report, wide, busy, onResolve }: Props) {
  const { t, i18n } = useTranslation();
  const styles = rowStyles(useTheme(), wide);
  const type = t(`admin.reports.type.${report.content_type}`);
  const reason = t(`admin.reports.reason.${report.reason}`);
  // Two identical buttons on every row: the accessible name says which report each one is for. A
  // hint would not do: react-native-web drops it, and on the web panel every button was just
  // «Revisada» (WCAG 2.4.6). The name starts with the visible label (WCAG 2.5.3).
  const imageUrl = mediaUrl(report.content_image_url);
  const resolveName = (action: string) => t('admin.reports.resolve.name', { action, type, reason });

  return (
    <View testID="report-row" role="listitem" style={styles.row}>
      <View style={styles.kind}>
        <Text style={styles.strong}>{type}</Text>
        <Text style={styles.secondary}>{reason}</Text>
      </View>
      <View style={styles.body}>
        <Text style={styles.primary}>{report.content_excerpt}</Text>
        {imageUrl && (
          <Image
            source={{ uri: imageUrl }}
            accessibilityLabel={t('admin.reports.image')}
            resizeMode="contain"
            style={styles.image}
          />
        )}
        {report.details !== null && (
          // Labelled, so the comment of the reporter is not told apart from the excerpt by style alone.
          <Text style={styles.secondary}>
            {t('admin.reports.detailsLabel', { details: report.details })}
          </Text>
        )}
      </View>
      <Text style={styles.date}>{formatEventDateTime(report.created_at, i18n.language)}</Text>
      {report.status === 'pending' && (
        <View style={styles.actions}>
          <QuietButton
            label={t('admin.reports.resolve.reviewed')}
            accessibilityLabel={resolveName(t('admin.reports.resolve.reviewed'))}
            busy={busy}
            onPress={() => onResolve(report.id, 'reviewed')}
          />
          <QuietButton
            label={t('admin.reports.resolve.dismissed')}
            accessibilityLabel={resolveName(t('admin.reports.resolve.dismissed'))}
            busy={busy}
            onPress={() => onResolve(report.id, 'dismissed')}
          />
        </View>
      )}
    </View>
  );
}

// Purely visual styles, left out of mutation testing on purpose (convencions/testing.md).
// Stryker disable all
function rowStyles({ spacing, colors, typography, radii }: Theme, wide: boolean) {
  return {
    row: {
      flexDirection: wide ? 'row' : 'column',
      alignItems: wide ? 'center' : 'stretch',
      gap: spacing.md,
      padding: spacing.md,
      borderRadius: radii.lg,
      borderWidth: 1,
      borderColor: colors.surface.glassBorder,
      backgroundColor: colors.surface.glassSolid,
    },
    kind: { gap: spacing.xs, ...(wide && { flexBasis: spacing.xxl * 4 }) },
    body: { gap: spacing.xs, ...(wide && { flex: 1 }) },
    date: {
      ...typography.caption,
      color: colors.text.secondary,
      ...(wide && { flexBasis: spacing.xxl * 3 }),
    },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    strong: { ...typography.bodyStrong, color: colors.text.primary },
    primary: { ...typography.body, color: colors.text.primary },
    secondary: { ...typography.caption, color: colors.text.secondary },
    image: { width: '100%', maxWidth: spacing.xxl * 8, aspectRatio: 4 / 3, borderRadius: radii.md },
  } as const;
}
// Stryker restore all
