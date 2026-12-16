import { Camera, Plus } from 'phosphor-react-native';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, Image, Pressable, Text, View } from 'react-native';

import { useAnnounceOnIos } from '../../../shared/a11y/useAnnounceOnIos';
import { errorMessage } from '../../../shared/errors';
import { focusRingShadow, useTheme } from '../../../shared/theme';
import { QuietButton } from '../../../shared/ui';
import { useCreateStory } from '../../stories/hooks/useStories';
import { authorName } from '../authorName';
import { useEventPosts } from '../hooks/usePosts';
import { mediaUrl, pickPostImage } from '../postImage';
import { NewPostModal } from './NewPostModal';
import { PhotoViewerModal, type ViewerPhoto } from './PhotoViewerModal';

/** Pages asked for by itself while the event has no photo yet (the rest wait for the scroll). */
const MAX_EMPTY_PAGES = 5;

/**
 * The photos of an event as one carousel (TG-950): square thumbnails, all the pages as it scrolls,
 * each opening a big view, and a fixed «+» beside them to post to this event.
 */
export function EventPhotoCarousel({ eventId }: { eventId: string }) {
  const { t } = useTranslation();
  const { colors, iconSizes, radii, spacing, touch, typography } = useTheme();
  const posts = useEventPosts(eventId);
  const [viewed, setViewed] = useState<ViewerPhoto | null>(null);
  const [composing, setComposing] = useState(false);
  const [focused, setFocused] = useState<string | null>(null);
  const createStory = useCreateStory(eventId);
  const [tooLarge, setTooLarge] = useState(false);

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

  const sent = createStory.isSuccess ? t('stories.row.sent') : undefined;
  const failure = tooLarge ? { code: 'IMAGE_TOO_LARGE', retryable: false } : createStory.error;
  const failureText = failure ? errorMessage(t, failure.code, failure.retryable) : undefined;
  useAnnounceOnIos(sent);
  useAnnounceOnIos(failureText);

  const addStory = async () => {
    setTooLarge(false);
    createStory.reset();
    const picked = await pickPostImage();
    if (picked.kind === 'picked') createStory.mutate(picked.image);
    else if (picked.kind === 'tooLarge') setTooLarge(true);
  };

  const canAsk = posts.hasNextPage && !posts.isFetchingNextPage && !posts.isFetchNextPageError;
  const giveUp = pages.length >= MAX_EMPTY_PAGES;
  // Two `endReached` in a row both pass `canAsk` before React shows `isFetchingNextPage`; by default
  // TanStack would cancel the request in flight and send it again, so the second call is ignored.
  const { fetchNextPage } = posts;
  const askNext = useCallback(() => void fetchNextPage({ cancelRefetch: false }), [fetchNextPage]);
  const searching = posts.isSuccess && photos.length === 0 && canAsk && !giveUp;
  useEffect(() => {
    if (searching) askNext();
  }, [searching, askNext, pages.length]);

  const textStyle = [typography.body, { color: colors.text.primary }];
  const size = touch.large;
  const ring = (id: string) => ({
    boxShadow: focused === id ? focusRingShadow(colors.focusRing) : undefined,
  });

  return (
    <View style={{ gap: spacing.sm }}>
      <View>
        <Text accessibilityRole="header" style={[typography.title, { color: colors.text.primary }]}>
          {t('posts.strip.title')}
        </Text>
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <FlatList
          testID="event-photo-carousel"
          // Only as wide as its photos, so the buttons follow the last one; it shrinks to scroll.
          style={{ flexGrow: 0, flexShrink: 1 }}
          horizontal
          data={photos}
          keyExtractor={(photo) => photo.id}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: spacing.sm, alignItems: 'center' }}
          onEndReached={() => {
            if (canAsk) askNext();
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
                width: size,
                height: size,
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
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('posts.strip.add')}
          onPress={() => setComposing(true)}
          onFocus={() => setFocused('add')}
          onBlur={() => setFocused(null)}
          style={{
            width: touch.min,
            height: touch.min,
            borderRadius: radii.pill,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: colors.surface.onGlass,
            ...ring('add'),
          }}
        >
          <Plus size={iconSizes.md} color={colors.text.primary} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('posts.strip.addStory')}
          accessibilityState={{ busy: createStory.isPending }}
          disabled={createStory.isPending}
          onPress={() => void addStory()}
          onFocus={() => setFocused('story')}
          onBlur={() => setFocused(null)}
          style={{
            width: touch.min,
            height: touch.min,
            borderRadius: radii.pill,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: colors.surface.onGlass,
            ...ring('story'),
          }}
        >
          {createStory.isPending ? (
            <ActivityIndicator color={colors.text.primary} />
          ) : (
            <Camera size={iconSizes.md} color={colors.text.primary} />
          )}
        </Pressable>
      </View>

      {sent && (
        <Text accessibilityLiveRegion="polite" style={textStyle}>
          {sent}
        </Text>
      )}

      {failureText && (
        <Text
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          style={[typography.body, { color: colors.state.danger }]}
        >
          {failureText}
        </Text>
      )}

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

      <PhotoViewerModal photo={viewed} onClose={() => setViewed(null)} />
      <NewPostModal visible={composing} eventId={eventId} onClose={() => setComposing(false)} />
    </View>
  );
}
