import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { type Theme, useTheme } from '../../../shared/theme';
import { GelSegmented, type SegmentOption } from '../../../shared/ui';
import type { ModerationContentKind } from '../api/moderationReviews';

const CONTENT_TYPES: readonly ModerationContentKind[] = ['chat_message', 'direct_message', 'post'];
type ContentTypeChoice = ModerationContentKind | 'all';

interface Props {
  contentType: ModerationContentKind | undefined;
  /** `undefined` shows every type of content. */
  onContentTypeChange: (contentType: ModerationContentKind | undefined) => void;
}

/**
 * Type filter for the human moderation review queue (TG-812 criteri 2): one choice at a time,
 * with an explicit option for every content type.
 */
export function ModerationFilters({ contentType, onContentTypeChange }: Props) {
  const { t } = useTranslation();
  const styles = filterStyles(useTheme());
  const options: SegmentOption<ContentTypeChoice>[] = [
    { value: 'all', label: t('admin.moderation.type.all') },
    ...CONTENT_TYPES.map((value) => ({
      value,
      label: t(`admin.moderation.type.${value}`),
    })),
  ];

  return (
    <View style={styles.filter}>
      <Text aria-hidden style={styles.label}>
        {t('admin.moderation.type.label')}
      </Text>
      <GelSegmented
        kind="choice"
        wrap
        accessibilityLabel={t('admin.moderation.type.label')}
        options={options}
        value={contentType ?? 'all'}
        onChange={(value) => onContentTypeChange(value === 'all' ? undefined : value)}
      />
    </View>
  );
}

// Purely visual styles, left out of mutation testing on purpose (convencions/testing.md).
// Stryker disable all
function filterStyles({ spacing, colors, typography }: Theme) {
  return {
    filter: { gap: spacing.sm },
    label: { ...typography.bodyStrong, color: colors.text.secondary },
  } as const;
}
// Stryker restore all
