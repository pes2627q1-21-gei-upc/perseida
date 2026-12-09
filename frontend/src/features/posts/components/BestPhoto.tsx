import { useTranslation } from 'react-i18next';
import { Image, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../../../shared/theme';
import { useBestPhoto } from '../hooks/usePhotoVotes';
import { mediaUrl } from '../postImage';

/** Characters of the author id in the generic name, as in PostItem. */
const TAG_LENGTH = 6;
/** The photo keeps this frame: the best photo is a highlight, not the full post. */
const RATIO = 4 / 3;

/**
 * The most voted photo of the event, highlighted above the posts (TG-67). Nothing while it
 * loads, if it fails or if no photo has votes yet: the posts are still there.
 */
export function BestPhoto({ eventId }: { eventId: string }) {
  const { t } = useTranslation();
  const { colors, radii, spacing, typography } = useTheme();
  const best = useBestPhoto(eventId);
  const post = best.data?.post;
  const url = mediaUrl(post?.image_url ?? null);
  if (!post || !url) return null;

  // Without a profile name, the same generic name as in the post (never the email).
  const author =
    post.author.name ??
    t('posts.item.anonymous', { tag: post.author.id.replaceAll('-', '').slice(-TAG_LENGTH) });
  return (
    <View
      testID="best-photo"
      style={[
        styles.card,
        { gap: spacing.sm, padding: spacing.md, borderRadius: radii.md },
        { borderColor: colors.surface.glassBorder },
      ]}
    >
      <Text accessibilityRole="header" style={[typography.title, { color: colors.text.primary }]}>
        {t('posts.best.title')}
      </Text>
      <Image
        source={{ uri: url }}
        accessibilityLabel={t('posts.item.photo', { author })}
        resizeMode="cover"
        style={[styles.photo, { borderRadius: radii.md }]}
      />
      <Text style={[typography.body, { color: colors.text.primary }]}>
        {t('posts.best.caption', { author, count: post.votes_count })}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1 },
  photo: { width: '100%', aspectRatio: RATIO },
});
