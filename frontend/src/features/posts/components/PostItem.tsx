import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../../../shared/theme';
import { ModerationNote } from '../../../shared/moderation/ModerationNote';
import { formatEventDateTime } from '../../events/formatEvent';
import { UserName } from '../../profile/components/UserName';
import type { Post } from '../api/posts';
import { authorName } from '../authorName';
import { useDeletePost, useUpdatePost } from '../hooks/usePosts';
import { loadedRatio, PHOTO_MAX_HEIGHT, PHOTO_RATIO } from '../photoRatio';
import { mediaUrl } from '../postImage';
import { OwnPostContent } from './OwnPostContent';
import { PhotoVote } from './PhotoVote';

interface Props {
  eventId: string;
  post: Post;
  /**
   * The post is from the session owner (true: it can be edited or deleted) or from someone else
   * (false: it can be reported). Undefined while the owner is not known: no actions at all.
   */
  own: boolean | undefined;
}

/**
 * One post of an event: author, date and text. The text is always plain text, never markup
 * nor a link (ADR-0024). The actions on it are those of OwnPostContent.
 */
export function PostItem({ eventId, post, own }: Props) {
  const { t, i18n } = useTranslation();
  const { colors, radii, spacing, typography } = useTheme();
  const update = useUpdatePost(eventId);
  const remove = useDeletePost(eventId);

  // The author sees her edit not published yet and its status; the others, the published text
  // (TG-81).
  const revision = own ? post.pending_revision : null;
  const text = revision?.text ?? post.text;
  const moderation = own ? (revision?.status ?? post.moderation_status) : 'approved';

  const photoUrl = mediaUrl(post.image_url);
  const [photoRatio, setPhotoRatio] = useState(PHOTO_RATIO);

  const meta = [
    authorName(post.author, t),
    formatEventDateTime(post.created_at, i18n.language),
    post.edited_at ? t('posts.item.edited') : null,
  ];

  return (
    <View
      style={[
        styles.card,
        {
          gap: spacing.sm,
          padding: spacing.md,
          borderRadius: radii.md,
          borderColor: colors.surface.glassBorder,
        },
      ]}
    >
      <View style={[styles.meta, { columnGap: spacing.sm }]}>
        {meta.map((part, index) => {
          if (!part) return null;
          const style = [
            index === 0 ? typography.bodyStrong : typography.caption,
            { color: index === 0 ? colors.text.primary : colors.text.secondary },
          ];
          // The name of someone else is a link to their public profile (TG-669).
          return index === 0 ? (
            <UserName
              key={index}
              userId={own ? undefined : post.author.id}
              name={part}
              textStyle={style}
            />
          ) : (
            <Text key={index} style={style}>
              {part}
            </Text>
          );
        })}
        <ModerationNote status={moderation} color={colors.text.secondary} />
      </View>

      <OwnPostContent
        postId={post.id}
        text={text}
        textStyle={[typography.body, { color: colors.text.primary }]}
        own={own}
        canEdit={post.moderation_status !== 'rejected'}
        onUpdate={(newText) => update.mutateAsync({ postId: post.id, text: newText })}
        remove={{
          mutate: () => remove.mutate(post.id),
          reset: remove.reset,
          isPending: remove.isPending,
          error: remove.error,
        }}
      >
        {photoUrl && (
          <Image
            source={{ uri: photoUrl }}
            accessibilityLabel={t('posts.item.photo', { author: meta[0] })}
            resizeMode="contain"
            // Until it loads, a 4:3 frame; then the proportion of the photo itself.
            onLoad={({ nativeEvent }) => {
              const ratio = loadedRatio(nativeEvent);
              if (ratio !== null) setPhotoRatio(ratio);
            }}
            style={[styles.photo, { aspectRatio: photoRatio, borderRadius: radii.md }]}
          />
        )}

        {/* The vote for the best photo (TG-67), once it is known whose the post is. */}
        {photoUrl && own !== undefined && <PhotoVote eventId={eventId} post={post} own={own} />}
      </OwnPostContent>
    </View>
  );
}

const styles = StyleSheet.create({
  photo: { width: '100%', maxHeight: PHOTO_MAX_HEIGHT },
  card: { borderWidth: 1 },
  meta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline' },
});
