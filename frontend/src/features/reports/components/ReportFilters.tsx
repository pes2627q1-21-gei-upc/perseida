import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { type Theme, useTheme } from '../../../shared/theme';
import { GelChip, GelSegmented } from '../../../shared/ui';
import type { ReportedContentType, ReportStatus } from '../api/reports';

const STATUSES: readonly ReportStatus[] = ['pending', 'reviewed', 'dismissed'];
const CONTENT_TYPES: readonly ReportedContentType[] = [
  'chat_message',
  'direct_message',
  'outing',
  'post',
];

interface Props {
  status: ReportStatus;
  contentType: ReportedContentType | undefined;
  onStatusChange: (status: ReportStatus) => void;
  /** `undefined` is every type of content. */
  onContentTypeChange: (contentType: ReportedContentType | undefined) => void;
}

/**
 * Filters of the queue (TG-80 criteri 5): the status as a choice of one (radio buttons) and the
 * type of content as chips (checkboxes), «Totes» being no filter. On a solid surface: the
 * controls are quiet text and a thin rim, so they need an opaque ground under them.
 */
export function ReportFilters({ status, contentType, onStatusChange, onContentTypeChange }: Props) {
  const { t } = useTranslation();
  const styles = filterStyles(useTheme());

  return (
    <View style={styles.panel}>
      <GelSegmented
        kind="choice"
        accessibilityLabel={t('admin.reports.status.label')}
        value={status}
        onChange={onStatusChange}
        options={STATUSES.map((value) => ({
          value,
          label: t(`admin.reports.status.${value}`),
        }))}
      />
      <View style={styles.chips}>
        <Text style={styles.chipsLabel}>{t('admin.reports.type.label')}</Text>
        <GelChip
          label={t('admin.reports.type.all')}
          selected={contentType === undefined}
          onPress={() => onContentTypeChange(undefined)}
        />
        {CONTENT_TYPES.map((value) => (
          <GelChip
            key={value}
            label={t(`admin.reports.type.${value}`)}
            selected={contentType === value}
            onPress={() => onContentTypeChange(value)}
          />
        ))}
      </View>
    </View>
  );
}

// Purely visual styles, left out of mutation testing on purpose (convencions/testing.md).
// Stryker disable all
function filterStyles({ spacing, colors, typography, radii }: Theme) {
  return {
    panel: {
      gap: spacing.md,
      padding: spacing.md,
      borderRadius: radii.lg,
      borderWidth: 1,
      borderColor: colors.surface.glassBorder,
      backgroundColor: colors.surface.glassSolid,
    },
    chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
    chipsLabel: { ...typography.bodyStrong, color: colors.text.secondary },
  } as const;
}
// Stryker restore all
