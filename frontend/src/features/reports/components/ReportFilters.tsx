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
 * type of content as chips (checkboxes) in a named group; pressing the chosen chip again leaves
 * no type, which is every type. The controls are quiet text and a thin rim, so the page puts
 * them on a solid surface.
 */
export function ReportFilters({ status, contentType, onStatusChange, onContentTypeChange }: Props) {
  const { t } = useTranslation();
  const styles = filterStyles(useTheme());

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
      <View
        accessibilityRole="group"
        accessibilityLabel={t('admin.reports.type.label')}
        style={styles.chips}
      >
        {/* The group already has this name for a screen reader: the text is only for the eyes. */}
        <Text aria-hidden style={styles.chipsLabel}>
          {t('admin.reports.type.label')}
        </Text>
        {CONTENT_TYPES.map((value) => (
          <GelChip
            key={value}
            label={t(`admin.reports.type.${value}`)}
            selected={contentType === value}
            onPress={() => onContentTypeChange(contentType === value ? undefined : value)}
          />
        ))}
      </View>
    </View>
  );
}

// Purely visual styles, left out of mutation testing on purpose (convencions/testing.md).
// Stryker disable all
function filterStyles({ spacing, colors, typography }: Theme) {
  return {
    filters: { gap: spacing.md },
    // Three segments would stretch across a whole desktop row: they keep a reasonable width.
    segmented: { maxWidth: spacing.xxl * 10 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
    chipsLabel: { ...typography.bodyStrong, color: colors.text.secondary },
  } as const;
}
// Stryker restore all
