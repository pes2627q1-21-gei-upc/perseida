import { Plus } from 'phosphor-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Image, Pressable, ScrollView, Text, View } from 'react-native';

import { useAnnounceOnIos } from '../../../shared/a11y/useAnnounceOnIos';
import { errorMessage } from '../../../shared/errors';
import { focusRingShadow, useTheme } from '../../../shared/theme';
import { QuietButton } from '../../../shared/ui';
import { authorName } from '../authorName';
import { useEventPosts } from '../hooks/usePosts';
import { mediaUrl } from '../postImage';
import { NewPostModal } from './NewPostModal';
import { PhotoViewerModal, type ViewerPhoto } from './PhotoViewerModal';

/**
 * Row of photo thumbnails of an event (TG-950): only the posts with a photo, first page only,
 * each opening a big view, and a «+» to post to this event.
 */
export function EventPostsStrip({ eventId }: { eventId: string }) {
  const { t } = useTranslation();
  const { colors, iconSizes, radii, spacing, touch, typography } = useTheme();
  const posts = useEventPosts(eventId);
  const [viewed, setViewed] = useState<ViewerPhoto | null>(null);
  const [composing, setComposing] = useState(false);
  const [focused, setFocused] = useState<string | null>(null);

  const photos = (posts.data?.pages[0]?.items ?? []).flatMap((post) => {
    const uri = mediaUrl(post.image_url);
    return uri ? [{ id: post.id, uri, author: authorName(post.author, t) }] : [];
  });
  const loadError = posts.isError
    ? errorMessage(t, posts.error.code, posts.error.retryable)
    : undefined;
  useAnnounceOnIos(loadError);
  const textStyle = [typography.body, { color: colors.text.primary }];
  const tile = { width: touch.min, height: touch.min };
  const tileLook = (id: string) => ({
    ...tile,
    borderRadius: radii.md,
    overflow: 'hidden' as const,
    boxShadow: focused === id ? focusRingShadow(colors.focusRing) : undefined,
  });

  return (
    <View style={{ gap: spacing.sm }}>
      <Text accessibilityRole="header" style={[typography.title, { color: colors.text.primary }]}>
        {t('posts.strip.title')}
      </Text>

      <ScrollView
        testID="event-posts-strip"
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: spacing.sm, alignItems: 'center' }}
      >
        {posts.isPending && (
          <ActivityIndicator
            color={colors.text.primary}
            accessibilityLabel={t('posts.list.loading')}
          />
        )}
        {photos.map((photo) => (
          <Pressable
            key={photo.id}
            accessibilityRole="button"
            accessibilityLabel={t('posts.item.photo', { author: photo.author })}
            onPress={() => setViewed({ uri: photo.uri, author: photo.author })}
            onFocus={() => setFocused(photo.id)}
            onBlur={() => setFocused(null)}
            style={tileLook(photo.id)}
          >
            <Image
              source={{ uri: photo.uri }}
              accessibilityLabel={t('posts.item.photo', { author: photo.author })}
              resizeMode="cover"
              style={tile}
            />
          </Pressable>
        ))}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('posts.strip.add')}
          onPress={() => setComposing(true)}
          onFocus={() => setFocused('add')}
          onBlur={() => setFocused(null)}
          style={{
            ...tileLook('add'),
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: colors.surface.onGlass,
          }}
        >
          <Plus size={iconSizes.md} color={colors.text.primary} />
        </Pressable>
      </ScrollView>

      {loadError && (
        <View style={{ gap: spacing.sm, alignItems: 'flex-start' }}>
          <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={textStyle}>
            {loadError}
          </Text>
          {posts.error?.retryable && (
            <QuietButton
              label={t('posts.list.retry')}
              accessibilityHint={t('posts.list.retryHint')}
              onPress={() => void posts.refetch()}
            />
          )}
        </View>
      )}

      {posts.isSuccess && photos.length === 0 && (
        <Text accessibilityLiveRegion="polite" style={textStyle}>
          {t('posts.strip.empty')}
        </Text>
      )}

      <PhotoViewerModal photo={viewed} onClose={() => setViewed(null)} />
      <NewPostModal visible={composing} eventId={eventId} onClose={() => setComposing(false)} />
    </View>
  );
}
