import { useTranslation } from 'react-i18next';
import { Image, StyleSheet, Text, View } from 'react-native';

import { useAnnounceOnIos } from '../../../shared/a11y/useAnnounceOnIos';
import { type Theme, useTheme } from '../../../shared/theme';
import { QuietButton } from '../../../shared/ui';
import { useBestPhoto } from '../hooks/usePhotoVotes';
import { mediaUrl } from '../postImage';

/** Characters of the author id in the generic name, as in PostItem. */
const TAG_LENGTH = 6;

/**
 * The most voted photo of the event, highlighted above the posts (TG-67). Nothing while it
 * loads or if no photo has votes yet; if it cannot be read, an accessible notice with a retry
 * (review of PR #286). The posts are still there.
 */
export function BestPhoto({ eventId }: { eventId: string }) {
  const { t } = useTranslation();
  const styles = createStyles(useTheme());
  const best = useBestPhoto(eventId);
  const failed = best.isError && !best.data;
  const errorText = failed ? t('posts.best.error') : undefined;
  // Android reads the live region; iOS needs the announcement.
  useAnnounceOnIos(errorText);
  const post = best.data?.post;
  const url = mediaUrl(post?.image_url ?? null);
  if (failed)
    return (
      <View testID="best-photo-error" style={styles.card}>
        {/* A polite live region, not an alert: it must not take over the alerts of the screen
            around it (the event sheet). */}
        <Text accessibilityLiveRegion="polite" style={styles.caption}>
          {errorText}
        </Text>
        {/* Its own text, which is also its name (WCAG 2.5.3): not the retry of the screen around. */}
        <QuietButton label={t('posts.best.retry')} onPress={() => void best.refetch()} />
      </View>
    );
  if (!post || !url) return null;

  // Without a profile name, the same generic name as in the post (never the email).
  const author =
    post.author.name ??
    t('posts.item.anonymous', { tag: post.author.id.replaceAll('-', '').slice(-TAG_LENGTH) });
  return (
    <View testID="best-photo" style={styles.card}>
      <Text accessibilityRole="header" style={styles.title}>
        {t('posts.best.title')}
      </Text>
      <Image
        source={{ uri: url }}
        accessibilityLabel={t('posts.item.photo', { author })}
        resizeMode="cover"
        style={styles.photo}
      />
      <Text style={styles.caption}>
        {t('posts.best.caption', { author, count: post.votes_count })}
      </Text>
    </View>
  );
}

// Purely visual styles, all from theme tokens: left out of mutation testing on purpose,
// (convencions/testing.md, «Mutation testing»).
// Stryker disable all

/** The photo keeps this frame: the best photo is a highlight, not the full post. */
const RATIO = 4 / 3;

function createStyles({ colors, radii, spacing, typography }: Theme) {
  return StyleSheet.create({
    card: {
      borderWidth: 1,
      gap: spacing.sm,
      padding: spacing.md,
      borderRadius: radii.md,
      borderColor: colors.surface.glassBorder,
    },
    title: { ...typography.title, color: colors.text.primary },
    photo: { width: '100%', aspectRatio: RATIO, borderRadius: radii.md },
    caption: { ...typography.body, color: colors.text.primary },
  });
}
// Stryker restore all
