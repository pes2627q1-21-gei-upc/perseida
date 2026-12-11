import { type ComponentRef, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useWindowDimensions, type View } from 'react-native';

import { moveFocusTo } from '../../../shared/a11y/moveFocusTo';
import { breakpoints } from '../../../shared/theme';
import { AdminQueueLayout } from '../../admin/components/AdminQueueLayout';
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
  const wide = useWindowDimensions().width >= breakpoints.tablet;
  const [contentType, setContentType] = useState<ModerationContentKind | undefined>(undefined);
  const queue = useModerationReviews({ contentType });
  const resolve = useResolveModerationReview();
  const title = useRef<ComponentRef<typeof View>>(null);

  const items = queue.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <AdminQueueLayout
      title={t('admin.moderation.title')}
      titleRef={title}
      filters={
        <ModerationFilters
          contentType={contentType}
          onContentTypeChange={(next) => {
            resolve.reset();
            setContentType(next);
          }}
        />
      }
      resolveError={resolve.isError ? resolve.error : null}
      resolveSuccessText={
        resolve.isSuccess ? t(`admin.moderation.resolved.${resolve.variables.decision}`) : null
      }
      isPending={queue.isPending}
      isError={queue.isError}
      error={queue.isError ? queue.error : null}
      onRetry={() => void queue.refetch()}
      isEmpty={queue.isSuccess && items.length === 0}
      emptyText={t('admin.moderation.empty')}
      hasItems={items.length > 0}
      listLabel={t('admin.moderation.list.label')}
      hasNextPage={Boolean(queue.hasNextPage)}
      isFetchingNextPage={queue.isFetchingNextPage}
      onFetchNextPage={() => void queue.fetchNextPage()}
      moreLabel={t('admin.moderation.more')}
      statusTexts={{
        loadingLabel: t('admin.moderation.loading'),
        retry: t('admin.moderation.retry'),
        retryHint: t('admin.moderation.retryHint'),
      }}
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
    </AdminQueueLayout>
  );
}
