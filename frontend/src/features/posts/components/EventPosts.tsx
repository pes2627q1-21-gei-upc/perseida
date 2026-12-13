import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Text, View } from 'react-native';

import { useAnnounceOnIos } from '../../../shared/a11y/useAnnounceOnIos';
import { errorMessage } from '../../../shared/errors';
import { useTheme } from '../../../shared/theme';
import { QuietButton } from '../../../shared/ui';
import { useCurrentUser } from '../../auth/hooks/useCurrentUser';
import type { Post } from '../api/posts';
import { useCreatePost, useEventPosts } from '../hooks/usePosts';
import { BestPhoto } from './BestPhoto';
import { PostForm } from './PostForm';
import { PostItem } from './PostItem';
import { PostModerationListener } from './PostModerationListener';

function isWaiting(status: string): boolean {
  return status === 'pending' || status === 'in_review';
}

/** The post, or an edit of it, waits for the verdict of the moderation (TG-81, TG-812). */
function waitsForVerdict(post: Post): boolean {
  return (
    isWaiting(post.moderation_status) ||
    (post.pending_revision != null && isWaiting(post.pending_revision.status))
  );
}

/**
 * Community posts of an event (TG-628, criterion 7): the form to publish, then the posts,
 * newest first, with loading, empty and error states and a button for the next page.
 * The own posts are the ones whose author is the session owner.
 */
export function EventPosts({ eventId }: { eventId: string }) {
  const { t } = useTranslation();
  const { colors, spacing, typography } = useTheme();
  const posts = useEventPosts(eventId);
  const create = useCreatePost(eventId);
  const me = useCurrentUser();

  const items = posts.data?.pages.flatMap((page) => page.items) ?? [];
  // The verdict on a post of the author arrives live (TG-81), only while one of hers waits for it.
  const myId = me.data?.id;
  const listens = items.some((post) => post.author.id === myId && waitsForVerdict(post));
  const textStyle = [typography.body, { color: colors.text.primary }];
  // The query keeps the error while it retries: hide it, so a second failure is read out too.
  const nextPageError =
    posts.isFetchNextPageError && !posts.isFetchingNextPage
      ? errorMessage(t, posts.error.code, posts.error.retryable)
      : undefined;
  useAnnounceOnIos(nextPageError);

  return (
    <View style={{ gap: spacing.md }}>
      {listens && <PostModerationListener eventId={eventId} />}
      <Text accessibilityRole="header" style={[typography.title, { color: colors.text.primary }]}>
        {t('posts.list.title')}
      </Text>

      <BestPhoto eventId={eventId} />

      <PostForm mode="create" onSubmit={(text, image) => create.mutateAsync({ text, image })} />

      {posts.isPending && (
        <ActivityIndicator
          color={colors.text.primary}
          accessibilityLabel={t('posts.list.loading')}
        />
      )}

      {/* Also with posts already in cache: they stay, but the reader is told they may be old. */}
      {posts.isError && !posts.isFetchNextPageError && (
        <View style={{ gap: spacing.sm }}>
          <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={textStyle}>
            {errorMessage(t, posts.error.code, posts.error.retryable)}
          </Text>
          {posts.error.retryable && (
            <QuietButton
              label={t('posts.list.retry')}
              accessibilityHint={t('posts.list.retryHint')}
              onPress={() => void posts.refetch()}
            />
          )}
        </View>
      )}

      {posts.isSuccess && items.length === 0 && (
        <Text accessibilityLiveRegion="polite" style={textStyle}>
          {t('posts.list.empty')}
        </Text>
      )}

      {items.length > 0 && (
        <View testID="event-posts-list" style={{ gap: spacing.md }}>
          {items.map((post) => (
            <PostItem
              key={post.id}
              eventId={eventId}
              post={post}
              own={me.data ? me.data.id === post.author.id : undefined}
            />
          ))}
        </View>
      )}

      {nextPageError && (
        <Text
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          // Stryker disable next-line ArrayDeclaration,ObjectLiteral: purely visual
          style={[typography.body, { color: colors.state.danger }]}
        >
          {nextPageError}
        </Text>
      )}

      {posts.hasNextPage && (
        <QuietButton
          label={t('posts.list.more')}
          busy={posts.isFetchingNextPage}
          onPress={() => void posts.fetchNextPage()}
        />
      )}
    </View>
  );
}
