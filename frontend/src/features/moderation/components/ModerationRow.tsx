import { useTranslation } from 'react-i18next';
import { Image, Text, View } from 'react-native';

import { type Theme, useTheme } from '../../../shared/theme';
import { QuietButton } from '../../../shared/ui';
import { formatEventDateTime } from '../../events/formatEvent';
import { mediaUrl } from '../../posts/postImage';
import type { ModerationReview, ReviewDecision } from '../api/moderationReviews';

interface Props {
  review: ModerationReview;
  /** Desktop: fields align in columns; on a phone they stack as a card. */
  wide: boolean;
  /** A resolution is in flight: buttons announce busy and ignore taps. */
  busy: boolean;
  onResolve: (reviewId: number, decision: ReviewDecision) => void;
}

/**
 * One item of the human moderation review queue (TG-812 criteris 2, 3, 4 i 8): content type,
 * optional edit badge, plain text, optional model category, author, date, and approve/reject
 * actions. Solid surface (no blur per row).
 */
export function ModerationRow({ review, wide, busy, onResolve }: Props) {
  const { t, i18n } = useTranslation();
  const styles = rowStyles(useTheme(), wide);
  const type = t(`admin.moderation.type.${review.content_type}`);
  const author = review.author.display_name ?? t('admin.moderation.anonymous');
  const resolveName = (action: string) =>
    t('admin.moderation.resolve.name', { action, type, author });
  const photoUrl = mediaUrl(review.image_url);

  return (
    <View testID="moderation-row" role="listitem" style={styles.row}>
      <View style={styles.kind}>
        <Text style={styles.strong}>{type}</Text>
        {review.is_edit && <Text style={styles.secondary}>{t('admin.moderation.editTag')}</Text>}
        <Text style={styles.secondary}>{author}</Text>
      </View>
      <View style={styles.body}>
        <Text style={styles.primary}>{review.text}</Text>
        {photoUrl ? (
          <Image
            source={{ uri: photoUrl }}
            accessible
            accessibilityRole="image"
            accessibilityLabel={t('admin.moderation.image')}
            resizeMode="contain"
            style={styles.image}
          />
        ) : null}
        {review.category !== null && (
          <Text style={styles.secondary}>
            {t('admin.moderation.categoryLabel', { category: review.category })}
          </Text>
        )}
      </View>
      <Text style={styles.date}>{formatEventDateTime(review.flagged_at, i18n.language)}</Text>
      <View style={styles.actions}>
        <QuietButton
          label={t('admin.moderation.resolve.approve')}
          accessibilityLabel={resolveName(t('admin.moderation.resolve.approve'))}
          busy={busy}
          onPress={() => onResolve(review.id, 'approve')}
        />
        <QuietButton
          label={t('admin.moderation.resolve.reject')}
          accessibilityLabel={resolveName(t('admin.moderation.resolve.reject'))}
          busy={busy}
          onPress={() => onResolve(review.id, 'reject')}
        />
      </View>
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
    kind: { flexBasis: wide ? spacing.xxl * 4 : undefined, gap: spacing.xs },
    body: { flex: wide ? 1 : undefined, gap: spacing.xs },
    date: { ...typography.caption, color: colors.text.secondary },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    strong: { ...typography.bodyStrong, color: colors.text.primary },
    primary: { ...typography.body, color: colors.text.primary },
    secondary: { ...typography.caption, color: colors.text.secondary },
    image: { width: '100%', maxWidth: spacing.xxl * 8, aspectRatio: 4 / 3, borderRadius: radii.md },
  } as const;
}
// Stryker restore all
