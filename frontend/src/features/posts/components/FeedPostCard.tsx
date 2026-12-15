import { ChatCircle, Heart, Sparkle } from 'phosphor-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';

import { ModerationNote } from '../../../shared/moderation/ModerationNote';
import { fontFamilies, type Theme, useTheme } from '../../../shared/theme';
import { formatEventDateTime } from '../../events/formatEvent';
import { UserName } from '../../profile/components/UserName';
import type { Post } from '../api/posts';
import { authorName } from '../authorName';
import { useDeleteFeedPost, useUpdateFeedPost } from '../hooks/useFeed';
import { loadedRatio, PHOTO_MAX_HEIGHT, PHOTO_RATIO } from '../photoRatio';
import { mediaUrl } from '../postImage';
import { OwnPostContent } from './OwnPostContent';

export interface FeedPostCardProps {
  post: Post;
  own: boolean | undefined;
  onOpenEvent: (eventId: string) => void;
  onToggleLike: (post: Post) => void;
  onOpenComments: (post: Post) => void;
  likeDisabled?: boolean;
}

/**
 * One post card in the general feed (TG-860): flat glass surface, author, date, optional event
 * tag, plain text (never markup or links, ADR-0024), optional photo, like/comment actions when
 * the post is approved, and edit/delete (own) or report (others).
 */
export function FeedPostCard({
  post,
  own,
  onOpenEvent,
  onToggleLike,
  onOpenComments,
  likeDisabled,
}: FeedPostCardProps) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const styles = createStyles(theme);
  const update = useUpdateFeedPost();
  const remove = useDeleteFeedPost();

  const author = authorName(post.author, t);
  const dateText = formatEventDateTime(post.created_at, i18n.language);

  // The author sees her pending revision and moderation status; others see the approved text (TG-81).
  const revision = own ? post.pending_revision : null;
  const text = revision?.text ?? post.text;
  const moderation = own ? (revision?.status ?? post.moderation_status) : 'approved';

  const photoUrl = mediaUrl(post.image_url);
  const [photoRatio, setPhotoRatio] = useState(PHOTO_RATIO);

  const event = post.event;
  const isApproved = post.moderation_status === 'approved';
  const likeActionLabel = post.liked_by_me ? t('feed.like.remove') : t('feed.like.add');
  const likeCountLabel = t('feed.like.count', { count: post.likes_count });

  return (
    <View style={styles.card}>
      <View style={styles.meta}>
        <UserName
          userId={own ? undefined : post.author.id}
          name={author}
          textStyle={styles.author}
        />
        <Text style={styles.metaText}>{dateText}</Text>
        {post.edited_at && <Text style={styles.metaText}>{t('posts.item.edited')}</Text>}
        <ModerationNote status={moderation} color={theme.colors.text.secondary} />
      </View>

      {event && (
        <View style={styles.eventTagRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={event.title}
            accessibilityHint={t('feed.eventTag.openHint', { title: event.title })}
            onPress={() => onOpenEvent(event.id)}
            // Stryker disable next-line all: purely visual pressed style
            style={({ pressed }) => [styles.eventTag, pressed && styles.actionPressed]}
          >
            <Sparkle
              size={theme.iconSizes.sm}
              weight="fill"
              color={theme.colors.brand}
              aria-hidden
            />
            <Text style={styles.eventTagText}>{event.title}</Text>
          </Pressable>
        </View>
      )}

      <OwnPostContent
        postId={post.id}
        text={text}
        textStyle={styles.body}
        own={own}
        canEdit={post.moderation_status !== 'rejected'}
        onUpdate={(newText) => update.mutateAsync({ post, text: newText })}
        remove={{
          mutate: () => remove.mutate(post),
          reset: remove.reset,
          isPending: remove.isPending,
          error: remove.error,
        }}
      >
        {photoUrl && (
          <Image
            source={{ uri: photoUrl }}
            accessibilityLabel={t('posts.item.photo', { author })}
            resizeMode="contain"
            onLoad={({ nativeEvent }) => {
              const ratio = loadedRatio(nativeEvent);
              if (ratio !== null) setPhotoRatio(ratio);
            }}
            // Stryker disable next-line ArrayDeclaration,ObjectLiteral: purely visual style
            style={[styles.photo, { aspectRatio: photoRatio }]}
          />
        )}

        {isApproved && (
          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${likeActionLabel}, ${likeCountLabel}`}
              aria-pressed={post.liked_by_me}
              // No `selected`: the label already changes with the state (TG-666).
              accessibilityState={{ disabled: Boolean(likeDisabled) }}
              disabled={likeDisabled}
              onPress={() => onToggleLike(post)}
              // Stryker disable all: purely visual pressed/disabled style
              style={({ pressed }) => [
                styles.actionButton,
                pressed && styles.actionPressed,
                likeDisabled && styles.actionDisabled,
              ]}
              // Stryker restore all
            >
              <Heart
                size={theme.iconSizes.sm}
                // Stryker disable next-line StringLiteral: icon weight is purely visual
                weight={post.liked_by_me ? 'fill' : 'regular'}
                color={post.liked_by_me ? theme.colors.state.danger : theme.colors.text.secondary}
                aria-hidden
              />
              {/* Stryker disable next-line ArrayDeclaration,ConditionalExpression,LogicalOperator: purely visual style */}
              <Text style={[styles.actionCount, post.liked_by_me && styles.likedCount]}>
                {post.likes_count}
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('feed.comments.open', { count: post.comments_count })}
              accessibilityHint={t('feed.comments.openHint')}
              onPress={() => onOpenComments(post)}
              // Stryker disable next-line all: purely visual pressed style
              style={({ pressed }) => [styles.actionButton, pressed && styles.actionPressed]}
            >
              <ChatCircle
                size={theme.iconSizes.sm}
                weight="regular"
                color={theme.colors.text.secondary}
                aria-hidden
              />
              <Text style={styles.actionCount}>{post.comments_count}</Text>
            </Pressable>
          </View>
        )}
      </OwnPostContent>
    </View>
  );
}

// Purely visual styles, all from theme tokens: left out of mutation testing on purpose.
// Stryker disable all
function createStyles({ colors, radii, spacing, touch, typography }: Theme) {
  return StyleSheet.create({
    card: {
      backgroundColor: colors.surface.glass,
      borderColor: colors.surface.glassBorder,
      borderWidth: 1,
      borderRadius: radii.md,
      padding: spacing.md,
      gap: spacing.sm,
    },
    meta: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'baseline',
      columnGap: spacing.sm,
      rowGap: spacing.xs,
    },
    author: {
      ...typography.bodyStrong,
      color: colors.text.primary,
    },
    metaText: {
      ...typography.caption,
      color: colors.text.secondary,
    },
    eventTagRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
    },
    eventTag: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      minHeight: touch.min,
      paddingHorizontal: spacing.sm,
      borderRadius: radii.pill,
      backgroundColor: colors.surface.onGlass,
      borderWidth: 1,
      borderColor: colors.surface.glassBorder,
    },
    eventTagText: {
      ...typography.caption,
      fontFamily: fontFamilies.sansSemiBold,
      color: colors.brand,
    },
    body: {
      ...typography.body,
      color: colors.text.primary,
    },
    photo: {
      width: '100%',
      maxHeight: PHOTO_MAX_HEIGHT,
      borderRadius: radii.md,
    },
    actions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingTop: spacing.xs,
    },
    actionButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.xs,
      minHeight: touch.min,
      minWidth: touch.min,
      paddingHorizontal: spacing.sm,
      borderRadius: radii.pill,
    },
    actionPressed: {
      backgroundColor: colors.surface.onGlass,
    },
    actionDisabled: {
      opacity: 0.5,
    },
    actionCount: {
      ...typography.caption,
      color: colors.text.secondary,
    },
    likedCount: {
      fontFamily: fontFamilies.sansSemiBold,
      color: colors.state.danger,
    },
  });
}
// Stryker restore all
