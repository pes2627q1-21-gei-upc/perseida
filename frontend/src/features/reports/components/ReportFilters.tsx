import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { type Theme, useTheme } from '../../../shared/theme';
import { GelSegmented, type SegmentOption } from '../../../shared/ui';
import type { ReportedContentType, ReportStatus } from '../api/reports';

const STATUSES: readonly ReportStatus[] = ['pending', 'reviewed', 'dismissed'];
const CONTENT_TYPES: readonly ReportedContentType[] = [
  'chat_message',
  'direct_message',
  'outing',
  'post',
];
type ContentTypeChoice = ReportedContentType | 'all';

interface Props {
  status: ReportStatus;
  contentType: ReportedContentType | undefined;
  onStatusChange: (status: ReportStatus) => void;
  /** `undefined` is every type of content. */
  onContentTypeChange: (contentType: ReportedContentType | undefined) => void;
}

/**
 * Filters of the queue (TG-80 criteri 5): both status and content type are single choices. The
 * explicit «all» type option clears the type filter while preserving the selected status.
 */
export function ReportFilters({ status, contentType, onStatusChange, onContentTypeChange }: Props) {
  const { t } = useTranslation();
  const styles = filterStyles(useTheme());
  const typeOptions: SegmentOption<ContentTypeChoice>[] = [
    { value: 'all', label: t('admin.reports.type.all') },
    ...CONTENT_TYPES.map((value) => ({
      value,
      label: t(`admin.reports.type.${value}`),
    })),
  ];

  return (
    <View style={styles.filters}>
      <View style={styles.segmented}>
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
      </View>
      <View style={styles.typeFilter}>
        {/* The group already has this name for a screen reader: the text is only for the eyes. */}
        <Text aria-hidden style={styles.chipsLabel}>
          {t('admin.reports.type.label')}
        </Text>
        <GelSegmented
          kind="choice"
          wrap
          accessibilityLabel={t('admin.reports.type.label')}
          options={typeOptions}
          value={contentType ?? 'all'}
          onChange={(value) => onContentTypeChange(value === 'all' ? undefined : value)}
        />
      </View>
    </View>
  );
}

// Purely visual styles, left out of mutation testing on purpose (convencions/testing.md).
// Stryker disable all
function filterStyles({ spacing, colors, typography }: Theme) {
  return {
    filters: { gap: spacing.md },
    // Keep the status choices from stretching across a whole desktop row.
    segmented: { maxWidth: spacing.xxl * 10 },
    typeFilter: { gap: spacing.sm },
    chipsLabel: { ...typography.bodyStrong, color: colors.text.secondary },
  } as const;
}
// Stryker restore all
