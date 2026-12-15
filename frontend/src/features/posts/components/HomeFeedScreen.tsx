import { useRouter } from 'expo-router';
import { Plus } from 'phosphor-react-native';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAnnounceOnIos } from '../../../shared/a11y/useAnnounceOnIos';
import { errorMessage } from '../../../shared/errors';
import { DEFAULT_LANGUAGE, type Language, SUPPORTED_LANGUAGES } from '../../../shared/i18n';
import { readingMaxWidth, type Theme, useTheme } from '../../../shared/theme';
import { GelButton, GlassPanel, QuietButton, SkyBackground, StatusPanel } from '../../../shared/ui';
import { useApodToday } from '../../apod/hooks/useApodToday';
import { useTabBarInset } from '../../navigation/useTabBarInset';
import { useUserProfile } from '../../profile/hooks/useUserProfile';
import type { Post } from '../api/posts';
import { useFeedPosts, useToggleLike } from '../hooks/useFeed';
import { useFeedModerationUpdates } from '../hooks/usePostModerationUpdates';
import { ApodFeedCard } from './ApodFeedCard';
import { FeedPostCard } from './FeedPostCard';
import { NewPostModal } from './NewPostModal';
import { PostCommentsModal } from './PostCommentsModal';

function appLanguage(code: string): Language {
  return SUPPORTED_LANGUAGES.find((language) => language === code) ?? DEFAULT_LANGUAGE;
}

/**
 * Main home screen with the general astronomical feed, highlighted APOD card, like/comment
 * interactions, and new-post modal (TG-860).
 */
export function HomeFeedScreen() {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const styles = createStyles(theme);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const tabBarInset = useTabBarInset();

  // The card shows the title in the language of the app, like the APOD screen (TG-869).
  const apod = useApodToday(appLanguage(i18n.language));
  const profile = useUserProfile();
  const feed = useFeedPosts();
  useFeedModerationUpdates();
  const toggleLike = useToggleLike();

  const [composeOpen, setComposeOpen] = useState(false);
  const [commentsPostId, setCommentsPostId] = useState<string | null>(null);

  const currentUser = profile.data;
  const posts: Post[] = feed.data?.pages.flatMap((page) => page.items) ?? [];

  const likeError = toggleLike.error
    ? errorMessage(t, toggleLike.error.code, toggleLike.error.retryable)
    : undefined;
  useAnnounceOnIos(likeError);

  const nextPageError =
    feed.isFetchNextPageError && feed.error
      ? errorMessage(t, feed.error.code, feed.error.retryable)
      : undefined;
  useAnnounceOnIos(nextPageError);

  const listHeader = useMemo(
    () =>
      apod.data ? (
        <View style={styles.apodWrap}>
          <ApodFeedCard testID="home-apod" apod={apod.data} onOpen={() => router.push('/apod')} />
        </View>
      ) : undefined,
    [apod.data, router, styles.apodWrap],
  );

  const handleEndReached = () => {
    if (feed.hasNextPage && !feed.isFetchingNextPage && !feed.isFetchNextPageError) {
      void feed.fetchNextPage();
    }
  };

  const renderEmpty = () => {
    if (feed.isPending) {
      return (
        <GlassPanel>
          <View style={styles.emptyBox}>
            <ActivityIndicator
              accessibilityRole="progressbar"
              size="large"
              color={theme.colors.brand}
            />
            <Text accessibilityLiveRegion="polite" style={styles.statusText}>
              {t('feed.loading')}
            </Text>
          </View>
        </GlassPanel>
      );
    }

    if (feed.isError) {
      return (
        <StatusPanel
          state="error"
          code={feed.error.code}
          onRetry={feed.error.retryable ? () => void feed.refetch() : undefined}
          texts={{
            loadingLabel: t('feed.loading'),
            retry: t('feed.retry'),
            retryHint: t('feed.retryHint'),
          }}
        />
      );
    }

    return (
      <GlassPanel>
        <View style={styles.emptyBox}>
          <Text style={styles.statusText}>{t('feed.empty')}</Text>
        </View>
      </GlassPanel>
    );
  };

  const renderFooter = () => {
    if (feed.isFetchingNextPage) {
      return (
        <View style={styles.footer}>
          <ActivityIndicator
            accessibilityRole="progressbar"
            accessibilityLabel={t('feed.loading')}
            color={theme.colors.brand}
          />
        </View>
      );
    }

    if (nextPageError) {
      return (
        <View style={styles.footer}>
          <GlassPanel>
            <View style={styles.footerError}>
              <Text
                accessibilityRole="alert"
                accessibilityLiveRegion="polite"
                style={styles.errorText}
              >
                {nextPageError}
              </Text>
              {feed.error?.retryable && (
                <QuietButton
                  label={t('feed.retry')}
                  accessibilityHint={t('feed.retryHint')}
                  onPress={() => void feed.fetchNextPage()}
                />
              )}
            </View>
          </GlassPanel>
        </View>
      );
    }

    return null;
  };

  return (
    <SkyBackground>
      <View
        testID="home-screen"
        style={[
          styles.screen,
          {
            // Stryker disable next-line ArithmeticOperator: visual spacing under the status bar.
            paddingTop: insets.top + theme.spacing.md,
          },
        ]}
      >
        <View style={styles.header}>
          <Text accessibilityRole="header" style={styles.title}>
            Perseida
          </Text>
          <GelButton
            label={t('feed.compose.open')}
            icon={<Plus size={theme.iconSizes.sm} color={theme.colors.gel.text} weight="bold" />}
            onPress={() => setComposeOpen(true)}
          />
        </View>

        {likeError && (
          <View style={styles.likeErrorWrap}>
            <Text
              accessibilityRole="alert"
              accessibilityLiveRegion="polite"
              style={styles.errorText}
            >
              {likeError}
            </Text>
          </View>
        )}

        <FlatList
          accessibilityLabel={t('feed.list.label')}
          style={styles.list}
          data={posts}
          keyExtractor={(item) => item.id}
          ListHeaderComponent={listHeader}
          renderItem={({ item }) => (
            <FeedPostCard
              post={item}
              own={currentUser ? item.author.id === currentUser.id : undefined}
              onOpenEvent={(eventId) => router.push(`/events/${eventId}`)}
              onToggleLike={(post) =>
                toggleLike.mutate({ postId: post.id, currentlyLiked: post.liked_by_me })
              }
              onOpenComments={(post) => setCommentsPostId(post.id)}
            />
          )}
          ListEmptyComponent={renderEmpty}
          ListFooterComponent={renderFooter}
          onEndReached={handleEndReached}
          onEndReachedThreshold={0.4}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={feed.isRefetching && !feed.isFetchingNextPage}
              onRefresh={() => void feed.refetch()}
              title={t('feed.refresh')}
              accessibilityLabel={t('feed.refresh')}
              // Stryker disable next-line all: purely visual refresh indicator color.
              tintColor={theme.colors.brand}
              // Stryker disable next-line all: purely visual refresh indicator colors.
              colors={[theme.colors.brand]}
            />
          }
          contentContainerStyle={[
            styles.listContent,
            {
              // Stryker disable next-line ArithmeticOperator: visual clearance above floating tab bar.
              paddingBottom: tabBarInset + theme.spacing.lg,
            },
          ]}
          // Stryker disable next-line BooleanLiteral: visual only.
          showsVerticalScrollIndicator={false}
        />

        <PostCommentsModal
          postId={commentsPostId}
          currentUserId={currentUser?.id}
          onClose={() => setCommentsPostId(null)}
        />

        <NewPostModal visible={composeOpen} onClose={() => setComposeOpen(false)} />
      </View>
    </SkyBackground>
  );
}

// Purely visual styles, all from theme tokens: left out of mutation testing on purpose.
// Stryker disable all
function createStyles({ colors, spacing, typography }: Theme) {
  return StyleSheet.create({
    screen: {
      flex: 1,
      alignItems: 'center',
      paddingHorizontal: spacing.md,
    },
    list: {
      width: '100%',
    },
    header: {
      width: '100%',
      maxWidth: readingMaxWidth,
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
      marginBottom: spacing.md,
    },
    likeErrorWrap: {
      width: '100%',
      maxWidth: readingMaxWidth,
      marginBottom: spacing.sm,
    },
    title: {
      ...typography.display,
      color: colors.text.primary,
    },
    listContent: {
      width: '100%',
      maxWidth: readingMaxWidth,
      alignSelf: 'center',
      gap: spacing.md,
      flexGrow: 1,
    },
    apodWrap: {
      marginBottom: spacing.xs,
    },
    emptyBox: {
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.lg,
    },
    statusText: {
      ...typography.body,
      color: colors.text.secondary,
      textAlign: 'center',
    },
    footer: {
      paddingVertical: spacing.md,
      alignItems: 'center',
    },
    footerError: {
      alignItems: 'center',
      gap: spacing.sm,
    },
    errorText: {
      ...typography.body,
      color: colors.state.danger,
      textAlign: 'center',
    },
  });
}
// Stryker restore all
