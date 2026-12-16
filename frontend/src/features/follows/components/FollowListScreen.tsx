import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AccessibilityInfo,
  ActivityIndicator,
  FlatList,
  Platform,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppError, errorMessage } from '../../../shared/errors';
import { readingMaxWidth, type Theme, touch, useTheme } from '../../../shared/theme';
import {
  Avatar,
  GelButton,
  GelSegmented,
  GlassPanel,
  SkyBackground,
  StatusPanel,
  TopBar,
} from '../../../shared/ui';
import { useCurrentUser } from '../../auth/hooks/useCurrentUser';
import { UserName } from '../../profile/components/UserName';
import type { FollowListItem } from '../api/follows';
import type { FollowListKind } from '../hooks/followKeys';
import { useFollowList } from '../hooks/useFollowList';
import { FollowButton } from './FollowButton';

interface Props {
  /** Whose followers and followed are listed. */
  userId: string;
  initialTab: FollowListKind;
  /** Told when the person presses a tab (not on the first render), so the route can write it. */
  onTabChange?: (tab: FollowListKind) => void;
  onBack: () => void;
}

/**
 * The followers and the followed of a user (TG-62), in two tabs. Each row is the avatar, the name
 * (it opens the quick card) and the follow button; the pages arrive at the end of the list. It
 * needs a connection: without one it says so instead of showing an empty list.
 */
export function FollowListScreen({ userId, initialTab, onTabChange, onBack }: Props) {
  const { t } = useTranslation();
  const theme = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<FollowListKind>(initialTab);
  const [barBottom, setBarBottom] = useState(0);
  const list = useFollowList(tab, userId);
  const isOwn = useCurrentUser(false).data?.id === userId;

  const texts = {
    loadingLabel: t('follows.list.loading'),
    retry: t('follows.list.retry'),
    retryHint: t('follows.list.retryHint'),
  };
  const retry = list.error?.retryable ? () => void list.refetch() : undefined;
  const padding = {
    paddingLeft: insets.left + theme.spacing.md,
    paddingRight: insets.right + theme.spacing.md,
    paddingBottom: insets.bottom + theme.spacing.lg,
  };

  const tabs = (
    <View style={styles.tabs}>
      <GelSegmented
        testID="follow-tabs"
        accessibilityLabel={t('follows.list.tabsLabel')}
        value={tab}
        onChange={(next) => {
          setTab(next);
          onTabChange?.(next);
        }}
        options={[
          { value: 'followers', label: t('follows.list.tabs.followers') },
          { value: 'following', label: t('follows.list.tabs.following') },
        ]}
      />
    </View>
  );

  const offlineText = t('follows.list.offline');
  const hasRows = list.items.length > 0;
  // The footer messages of a list that already has rows.
  const pageError = list.isError && hasRows ? list.error : undefined;
  const pageErrorText = pageError
    ? errorMessage(t, pageError.code, pageError.retryable)
    : undefined;
  // Without connection at the end of the list the next page waits: say it, the rows stay.
  const pageWaits = !list.isError && hasRows && list.hasNextPage && list.fetchStatus === 'paused';
  const emptyText =
    !list.isError && !list.isPending && !hasRows
      ? t(`follows.list.${isOwn ? 'emptyOwn' : 'empty'}.${tab}`)
      : undefined;
  const fullOffline = list.isError && !hasRows && list.error.kind === 'network';
  const announcement =
    emptyText ?? (fullOffline || pageWaits ? offlineText : (pageErrorText ?? undefined));
  useEffect(() => {
    // Android reads the live region by itself; iOS needs an explicit announcement.
    if (announcement && Platform.OS === 'ios')
      AccessibilityInfo.announceForAccessibility(announcement);
  }, [announcement]);

  let content;
  if (fullOffline) {
    // Without connection the list is neither empty nor broken: it just needs one.
    content = (
      <View style={[styles.status, padding]}>
        <GlassPanel>
          <View style={styles.statusBody}>
            <Text
              accessibilityRole="alert"
              accessibilityLiveRegion="polite"
              style={styles.statusText}
            >
              {offlineText}
            </Text>
            {retry && (
              <GelButton label={texts.retry} accessibilityHint={texts.retryHint} onPress={retry} />
            )}
          </View>
        </GlassPanel>
      </View>
    );
  } else if (list.isError && !hasRows) {
    content = (
      <StatusPanel
        state="error"
        code={list.error instanceof AppError ? list.error.code : 'INTERNAL_ERROR'}
        onRetry={retry}
        texts={texts}
      />
    );
  } else if (list.isPending) {
    content = <StatusPanel state="loading" texts={texts} />;
  } else if (emptyText) {
    content = (
      <View style={[styles.status, padding]}>
        <GlassPanel>
          <Text accessibilityLiveRegion="polite" style={styles.statusText}>
            {emptyText}
          </Text>
        </GlassPanel>
      </View>
    );
  } else {
    let footer;
    if (list.isFetchingNextPage) {
      footer = (
        <ActivityIndicator
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={t('follows.list.loadingMore')}
          color={theme.colors.text.primary}
        />
      );
    } else if (pageErrorText) {
      footer = (
        <View style={styles.statusBody}>
          <Text
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
            style={styles.statusText}
          >
            {pageErrorText}
          </Text>
          {pageError?.retryable && (
            <GelButton
              label={texts.retry}
              accessibilityHint={texts.retryHint}
              onPress={() => void list.fetchNextPage()}
            />
          )}
        </View>
      );
    } else if (pageWaits) {
      footer = (
        <Text accessibilityLiveRegion="polite" style={styles.statusText}>
          {offlineText}
        </Text>
      );
    }
    content = (
      <FlatList
        testID="follow-list"
        accessibilityRole="list"
        accessibilityLabel={t(`follows.list.label.${tab}`)}
        data={list.items}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => <FollowRow item={item} styles={styles} />}
        onEndReached={() => {
          // Not cancelling the page in flight: several events of the end of the list ask once.
          // After a failure it waits for the retry button: asking again would loop.
          if (list.hasNextPage && !list.isFetchingNextPage && !list.isError)
            void list.fetchNextPage({ cancelRefetch: false });
        }}
        ListFooterComponent={footer}
        contentContainerStyle={[styles.rows, padding]}
      />
    );
  }

  return (
    <SkyBackground>
      <TopBar
        title={t(`follows.list.title.${tab}`)}
        testID="follow-list-top-bar"
        onBack={onBack}
        onLayout={setBarBottom}
      />
      <View style={[styles.fill, { paddingTop: barBottom }]}>
        {tabs}
        {content}
      </View>
    </SkyBackground>
  );
}

function FollowRow({ item, styles }: { item: FollowListItem; styles: Styles }) {
  const { t } = useTranslation();
  const name = item.display_name ?? t('profile.public.unknownUser');
  return (
    <GlassPanel>
      <View style={styles.row}>
        <Avatar uri={item.avatar_url} name={name} size={touch.min} />
        <View style={styles.name}>
          <UserName userId={item.id} name={name} textStyle={styles.nameText} />
        </View>
        <FollowButton user={{ id: item.id, displayName: name }} />
      </View>
    </GlassPanel>
  );
}

type Styles = ReturnType<typeof createStyles>;

// Purely visual styles, all from theme tokens. They are left out of mutation testing on
// purpose (convencions/testing.md, «Mutation testing»). Behaviour stays in the JSX above.
// Stryker disable all
function createStyles({ colors, spacing, typography }: Theme) {
  const column = { width: '100%', alignSelf: 'center', maxWidth: readingMaxWidth } as const;
  return StyleSheet.create({
    fill: { flex: 1 },
    tabs: { ...column, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
    rows: { ...column, gap: spacing.sm, paddingTop: spacing.xs },
    status: { ...column, paddingTop: spacing.md },
    statusBody: { alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm },
    statusText: { ...typography.body, color: colors.text.primary, textAlign: 'center' },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    name: { flex: 1 },
    nameText: { ...typography.bodyStrong, color: colors.text.primary },
  });
}
// Stryker restore all
