import { Plus } from 'phosphor-react-native';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, Image, Pressable, Text, View } from 'react-native';

import { useAnnounceOnIos } from '../../../shared/a11y/useAnnounceOnIos';
import { errorMessage } from '../../../shared/errors';
import { focusRingShadow, useTheme } from '../../../shared/theme';
import { QuietButton } from '../../../shared/ui';
import { authorName } from '../authorName';
import { useEventPosts } from '../hooks/usePosts';
import { mediaUrl } from '../postImage';
import { NewPostModal } from './NewPostModal';
import { PhotoViewerModal, type ViewerPhoto } from './PhotoViewerModal';

/** Pages asked for by itself while the event has no photo yet (the rest wait for the scroll). */
const MAX_EMPTY_PAGES = 5;
/** A photo is a tall frame (3:4), so the next one peeks out of the row. */
const PHOTO_RATIO = 4 / 3;

/**
 * The photos of an event as one carousel (TG-950): big tall photos, all the pages as it scrolls,
 * each opening a big view, and a «+» next to the title to post to this event.
 */
export function EventPhotoCarousel({ eventId }: { eventId: string }) {
  const { t } = useTranslation();
  const { colors, iconSizes, radii, spacing, touch, typography } = useTheme();
  const posts = useEventPosts(eventId);
  const [viewed, setViewed] = useState<ViewerPhoto | null>(null);
  const [composing, setComposing] = useState(false);
  const [focused, setFocused] = useState<string | null>(null);

  const pages = posts.data?.pages ?? [];
  const photos = pages
    .flatMap((page) => page.items)
    .flatMap((post) => {
      const uri = mediaUrl(post.image_url);
      return uri ? [{ id: post.id, uri, author: authorName(post.author, t) }] : [];
    });
  const loadError = posts.isError
    ? errorMessage(t, posts.error.code, posts.error.retryable)
    : undefined;
  useAnnounceOnIos(loadError);

  const canAsk = posts.hasNextPage && !posts.isFetchingNextPage && !posts.isFetchNextPageError;
  const giveUp = pages.length >= MAX_EMPTY_PAGES;
  const { fetchNextPage } = posts;
  const searching = posts.isSuccess && photos.length === 0 && canAsk && !giveUp;
  useEffect(() => {
    if (searching) void fetchNextPage();
  }, [searching, fetchNextPage, pages.length]);

  const textStyle = [typography.body, { color: colors.text.primary }];
  const width = touch.large * 2;
  const ring = (id: string) => ({
    boxShadow: focused === id ? focusRingShadow(colors.focusRing) : undefined,
  });

  return (
    <View style={{ gap: spacing.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Text
          accessibilityRole="header"
          style={[typography.title, { flex: 1, color: colors.text.primary }]}
        >
          {t('posts.strip.title')}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('posts.strip.add')}
          onPress={() => setComposing(true)}
          onFocus={() => setFocused('add')}
          onBlur={() => setFocused(null)}
          style={{
            width: touch.min,
            height: touch.min,
            borderRadius: radii.md,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: colors.surface.onGlass,
            ...ring('add'),
          }}
        >
          <Plus size={iconSizes.md} color={colors.text.primary} />
        </Pressable>
      </View>

      <FlatList
        testID="event-photo-carousel"
        horizontal
        data={photos}
        keyExtractor={(photo) => photo.id}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: spacing.sm, alignItems: 'center' }}
        onEndReached={() => {
          if (canAsk) void fetchNextPage();
        }}
        ListFooterComponent={
          posts.isPending || posts.isFetchingNextPage ? (
            <ActivityIndicator
              color={colors.text.primary}
              accessibilityLabel={t('posts.list.loading')}
            />
          ) : undefined
        }
        renderItem={({ item: photo }) => (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('posts.item.photo', { author: photo.author })}
            onPress={() => setViewed({ uri: photo.uri, author: photo.author })}
            onFocus={() => setFocused(photo.id)}
            onBlur={() => setFocused(null)}
            style={{
              width,
              height: width * PHOTO_RATIO,
              borderRadius: radii.md,
              overflow: 'hidden',
              ...ring(photo.id),
            }}
          >
            <Image
              source={{ uri: photo.uri }}
              accessible={false}
              resizeMode="cover"
              style={{ width: '100%', height: '100%' }}
            />
          </Pressable>
        )}
      />

      {loadError && (
        <View style={{ gap: spacing.sm, alignItems: 'flex-start' }}>
          <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={textStyle}>
            {loadError}
          </Text>
          {posts.error?.retryable && (
            <QuietButton
              label={t('posts.list.retry')}
              accessibilityHint={t('posts.list.retryHint')}
              onPress={() => void (posts.isFetchNextPageError ? fetchNextPage() : posts.refetch())}
            />
          )}
        </View>
      )}

      {posts.isSuccess &&
        photos.length === 0 &&
        !posts.isFetchingNextPage &&
        (!canAsk || giveUp) && (
          <Text accessibilityLiveRegion="polite" style={textStyle}>
            {t('posts.strip.empty')}
          </Text>
        )}

      <PhotoViewerModal photo={viewed} onClose={() => setViewed(null)} />
      <NewPostModal visible={composing} eventId={eventId} onClose={() => setComposing(false)} />
    </View>
  );
}
