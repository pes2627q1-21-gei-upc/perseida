import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { type Theme, useTheme } from '../../../shared/theme';
import { GelChip } from '../../../shared/ui';
import type { ModerationContentKind } from '../api/moderationReviews';

const CONTENT_TYPES: readonly ModerationContentKind[] = ['chat_message', 'direct_message', 'post'];

interface Props {
  contentType: ModerationContentKind | undefined;
  /** `undefined` shows every type of content. */
  onContentTypeChange: (contentType: ModerationContentKind | undefined) => void;
}

/**
 * Type filter for the human moderation review queue (TG-812 criteri 2): checkboxes in a named
 * group; pressing the active chip again clears the filter.
 */
export function ModerationFilters({ contentType, onContentTypeChange }: Props) {
  const { t } = useTranslation();
  const styles = filterStyles(useTheme());

  return (
    <View
      accessibilityRole="group"
      accessibilityLabel={t('admin.moderation.type.label')}
      style={styles.chips}
    >
      <Text aria-hidden style={styles.label}>
        {t('admin.moderation.type.label')}
      </Text>
      {CONTENT_TYPES.map((value) => (
        <GelChip
          key={value}
          label={t(`admin.moderation.type.${value}`)}
          selected={contentType === value}
          onPress={() => onContentTypeChange(contentType === value ? undefined : value)}
        />
      ))}
    </View>
  );
}

// Purely visual styles, left out of mutation testing on purpose (convencions/testing.md).
// Stryker disable all
function filterStyles({ spacing, colors, typography }: Theme) {
  return {
    chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
    label: { ...typography.bodyStrong, color: colors.text.secondary },
  } as const;
}
// Stryker restore all
