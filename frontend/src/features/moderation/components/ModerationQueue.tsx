import { type ComponentRef, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Text, useWindowDimensions, View } from 'react-native';

import { moveFocusTo } from '../../../shared/a11y/moveFocusTo';
import { errorMessage } from '../../../shared/errors';
import { breakpoints, type Theme, useTheme } from '../../../shared/theme';
import { QuietButton, StatusPanel } from '../../../shared/ui';
import type { ModerationContentKind } from '../api/moderationReviews';
import { useModerationReviews, useResolveModerationReview } from '../hooks/useModerationReviews';
import { ModerationFilters } from './ModerationFilters';
import { ModerationRow } from './ModerationRow';

/**
 * Human moderation review queue of the admin panel (TG-812 criteris 2, 3, 4 i 8): content
 * flagged by automatic moderation, filtered by type, oldest first and paginated by cursor.
 */
export function ModerationQueue() {
  const { t } = useTranslation();
  const styles = queueStyles(useTheme());
  const wide = useWindowDimensions().width >= breakpoints.tablet;
  const [contentType, setContentType] = useState<ModerationContentKind | undefined>(undefined);
  const queue = useModerationReviews({ contentType });
  const resolve = useResolveModerationReview();
  const title = useRef<ComponentRef<typeof View>>(null);

  const items = queue.data?.pages.flatMap((page) => page.items) ?? [];
  const statusTexts = {
    loadingLabel: t('admin.moderation.loading'),
    retry: t('admin.moderation.retry'),
    retryHint: t('admin.moderation.retryHint'),
  };

  return (
    <View style={styles.page}>
      <View style={styles.header}>
        <View ref={title} accessible accessibilityRole="header" tabIndex={-1}>
          <Text style={styles.title}>{t('admin.moderation.title')}</Text>
        </View>

        <ModerationFilters
          contentType={contentType}
          onContentTypeChange={(next) => {
            resolve.reset();
            setContentType(next);
          }}
        />
      </View>

      {resolve.isError && (
        <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>
          {errorMessage(t, resolve.error.code, resolve.error.retryable)}
        </Text>
      )}

      {resolve.isSuccess && (
        <Text accessibilityLiveRegion="polite" style={styles.notice}>
          {t(`admin.moderation.resolved.${resolve.variables.decision}`)}
        </Text>
      )}

      {queue.isPending && <StatusPanel state="loading" texts={statusTexts} />}

      {queue.isError && (
        <StatusPanel
          state="error"
          code={queue.error.code}
          onRetry={queue.error.retryable ? () => void queue.refetch() : undefined}
          texts={statusTexts}
        />
      )}

      {queue.isSuccess && items.length === 0 && (
        <Text accessibilityLiveRegion="polite" style={styles.notice}>
          {t('admin.moderation.empty')}
        </Text>
      )}

      {items.length > 0 && (
        <View
          accessibilityRole="list"
          accessibilityLabel={t('admin.moderation.list.label')}
          style={styles.list}
        >
          {items.map((review) => (
            <ModerationRow
              key={review.id}
              review={review}
              wide={wide}
              busy={resolve.isPending}
              onResolve={(reviewId, decision) =>
                resolve.mutate(
                  { reviewId, decision },
                  {
                    onSuccess: () => {
                      // Stryker disable next-line ConditionalExpression: the ref is set once mounted; the guard is for the type.
                      if (title.current) moveFocusTo(title.current);
                    },
                  },
                )
              }
            />
          ))}
        </View>
      )}

      {queue.hasNextPage && (
        <View style={styles.more}>
          <QuietButton
            label={t('admin.moderation.more')}
            busy={queue.isFetchingNextPage}
            onPress={() => void queue.fetchNextPage()}
          />
        </View>
      )}
    </View>
  );
}

// Purely visual styles, left out of mutation testing on purpose (convencions/testing.md).
// Stryker disable all
function queueStyles({ spacing, colors, typography, radii }: Theme) {
  const surface = {
    padding: spacing.md,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.surface.glassBorder,
    backgroundColor: colors.surface.glassSolid,
  } as const;
  return {
    page: { gap: spacing.lg },
    header: { ...surface, gap: spacing.md },
    title: { ...typography.headline, color: colors.text.primary },
    list: { gap: spacing.md },
    notice: { ...surface, ...typography.body, color: colors.text.primary },
    error: { ...surface, ...typography.body, color: colors.state.danger },
    more: { alignSelf: 'flex-start' },
  } as const;
}
// Stryker restore all
