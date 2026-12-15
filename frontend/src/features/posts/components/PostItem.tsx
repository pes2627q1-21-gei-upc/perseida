import { NotePencil, Trash } from 'phosphor-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, StyleSheet, Text, View } from 'react-native';

import { useAnnounceOnIos } from '../../../shared/a11y/useAnnounceOnIos';
import { errorMessage } from '../../../shared/errors';
import { useTheme } from '../../../shared/theme';
import { ActionIconButton, GelButton, QuietButton } from '../../../shared/ui';
import { ModerationNote } from '../../../shared/moderation/ModerationNote';
import { formatEventDateTime } from '../../events/formatEvent';
import { UserName } from '../../profile/components/UserName';
import { ContentMenu } from '../../reports/components/ContentMenu';
import type { Post } from '../api/posts';
import { authorName } from '../authorName';
import { useDeletePost, useUpdatePost } from '../hooks/usePosts';
import { mediaUrl } from '../postImage';
import { PhotoVote } from './PhotoVote';
import { PostForm } from './PostForm';

interface Props {
  eventId: string;
  post: Post;
  /**
   * The post is from the session owner (true: it can be edited or deleted) or from someone else
   * (false: it can be reported). Undefined while the owner is not known: no actions at all.
   */
  own: boolean | undefined;
}

type Mode = 'view' | 'edit' | 'confirmDelete';

/** Frame of a photo while it loads (TG-96). */
const PHOTO_RATIO = 4 / 3;
/** The photo never takes more than this height, whatever its proportion. */
const PHOTO_MAX_HEIGHT = 320;

/**
 * The proportion of a loaded photo, or null if its size is not known. On phones the size comes
 * in `source`; react-native-web passes the load event of the DOM instead, with no `source`, and
 * the size is that of the image element (`target.naturalWidth/Height`).
 */
function loadedRatio(nativeEvent: {
  source?: { width: number; height: number };
  target?: { naturalWidth?: number; naturalHeight?: number };
}): number | null {
  const width = nativeEvent.source?.width ?? nativeEvent.target?.naturalWidth ?? 0;
  const height = nativeEvent.source?.height ?? nativeEvent.target?.naturalHeight ?? 0;
  return width > 0 && height > 0 ? width / height : null;
}

/**
 * One post of an event: author, date and text. The text is always plain text, never markup
 * nor a link (ADR-0024). Own posts are edited in place and deleted after a confirmation in
 * place too, which works the same on phones and on the web.
 */
export function PostItem({ eventId, post, own }: Props) {
  const { t, i18n } = useTranslation();
  const { colors, iconSizes, radii, spacing, typography } = useTheme();
  const [mode, setMode] = useState<Mode>('view');
  const update = useUpdatePost(eventId);
  const remove = useDeletePost(eventId);
  const removeError = remove.error
    ? errorMessage(t, remove.error.code, remove.error.retryable)
    : undefined;
  useAnnounceOnIos(removeError);

  // The author sees her edit not published yet and its status; the others, the published text
  // (TG-81).
  const revision = own ? post.pending_revision : null;
  const text = revision?.text ?? post.text;
  const moderation = own ? (revision?.status ?? post.moderation_status) : 'approved';
  const canEdit = post.moderation_status !== 'rejected';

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

      {mode === 'edit' ? (
        <PostForm
          mode="edit"
          initialText={text}
          onSubmit={async (newText) => {
            await update.mutateAsync({ postId: post.id, text: newText });
            setMode('view');
          }}
          onCancel={() => setMode('view')}
        />
      ) : (
        <Text selectable style={[typography.body, { color: colors.text.primary }]}>
          {text}
        </Text>
      )}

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

      {own === false && (
        <View style={styles.report}>
          <ContentMenu contentType="post" contentId={post.id} />
        </View>
      )}

      {own && mode === 'view' && (
        <View style={[styles.actions, { gap: spacing.md }]}>
          {canEdit && (
            <ActionIconButton
              label={t('posts.item.edit')}
              icon={<NotePencil size={iconSizes.sm} color={colors.text.primary} />}
              accessibilityHint={t('posts.item.editHint')}
              onPress={() => setMode('edit')}
            />
          )}
          <ActionIconButton
            label={t('posts.item.delete')}
            tone="danger"
            icon={<Trash size={iconSizes.sm} color={colors.state.danger} />}
            accessibilityHint={t('posts.item.deleteHint')}
            onPress={() => {
              remove.reset();
              setMode('confirmDelete');
            }}
          />
        </View>
      )}

      {mode === 'confirmDelete' && (
        <View style={{ gap: spacing.sm }}>
          {/* An alert: the button that had the focus is gone, so the question is announced. */}
          <Text
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
            style={[typography.bodyStrong, { color: colors.text.primary }]}
          >
            {t('posts.item.confirmDelete')}
          </Text>
          <View style={[styles.actions, { gap: spacing.md }]}>
            <QuietButton label={t('posts.form.cancel')} onPress={() => setMode('view')} />
            <GelButton
              label={t('posts.item.delete')}
              busy={remove.isPending}
              onPress={() => remove.mutate(post.id)}
            />
          </View>
        </View>
      )}

      {removeError && (
        <Text
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          // Stryker disable next-line ArrayDeclaration,ObjectLiteral: purely visual
          style={[typography.body, { color: colors.state.danger }]}
        >
          {removeError}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  photo: { width: '100%', maxHeight: PHOTO_MAX_HEIGHT },
  card: { borderWidth: 1 },
  meta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline' },
  report: { alignItems: 'flex-end' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end' },
});
