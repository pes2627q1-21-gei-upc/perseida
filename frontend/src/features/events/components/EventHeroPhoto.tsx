import { useTranslation } from 'react-i18next';
import { Image, StyleSheet } from 'react-native';

import { useTheme } from '../../../shared/theme';
import { useBestPhoto } from '../../posts/hooks/usePhotoVotes';
import { mediaUrl } from '../../posts/postImage';

/** Characters of the author id in the generic name, as in PostItem. */
const TAG_LENGTH = 6;
/** The photo keeps a wide frame, so the summary does not grow with each picture. */
const RATIO = 16 / 9;

/**
 * The main image of the summary of an event (TG-957): the most voted photo, only the image.
 * Nothing while it loads, if there is none or if it cannot be read.
 */
export function EventHeroPhoto({ eventId }: { eventId: string }) {
  const { t } = useTranslation();
  const { radii } = useTheme();
  const post = useBestPhoto(eventId).data?.post;
  const url = mediaUrl(post?.image_url ?? null);
  if (!post || !url) return null;

  // Without a profile name, the same generic name as in the post (never the email).
  const author =
    post.author.name ??
    t('posts.item.anonymous', { tag: post.author.id.replaceAll('-', '').slice(-TAG_LENGTH) });
  return (
    <Image
      source={{ uri: url }}
      accessibilityLabel={t('posts.item.photo', { author })}
      resizeMode="cover"
      style={[styles.photo, { borderRadius: radii.md }]}
    />
  );
}

const styles = StyleSheet.create({
  photo: { width: '100%', aspectRatio: RATIO },
});
