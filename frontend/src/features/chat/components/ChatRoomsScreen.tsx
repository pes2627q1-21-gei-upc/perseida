import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { UpdatedAt } from '../../../shared/offline/UpdatedAt';
import { useSocket } from '../../../shared/realtime';
import { readingMaxWidth, type Theme, useTheme } from '../../../shared/theme';
import { GelButton, GlassPanel, SkyBackground, StatusPanel } from '../../../shared/ui';
import { useCurrentUser } from '../../auth/hooks/useCurrentUser';
import { socketAuth } from '../../auth/socketAuth';
import { ConversationRow } from '../../direct-chat/components/ConversationRow';
import { UnreadTotal } from '../../direct-chat/components/UnreadTotal';
import { conversationEntry } from '../../direct-chat/conversationRow';
import { useConversations } from '../../direct-chat/hooks/useDirectChat';
import { useTabBarInset } from '../../navigation/useTabBarInset';
import { useMySubscriptions } from '../../events/hooks/useSubscriptions';
import { useRooms } from '../hooks/useChat';
import { useOutingsById } from '../../outings/hooks/useOutings';
import { buildChatList, buildRoomList, roomEntryId, roomEntryPath } from '../roomList';
import { useAnnounceOnIos } from '../../../shared/a11y/useAnnounceOnIos';
import { ConnectionClosedNotice } from './ConnectionClosedNotice';
import { ReloadFailedAlert } from './ReloadFailedAlert';
import { RoomListItem } from './RoomListItem';

/**
 * The chat tab (TG-469, TG-865): every chat of the person in one list, newest message first. The
 * rooms of the events she is subscribed to (the subscriptions say what is listed and the rooms
 * what was said last), the ones of her outings and her private chats. The list keeps itself up to
 * date (useRooms, useConversations). The page only orchestrates; tapping a row opens its chat.
 */
export function ChatRoomsScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const { colors, spacing } = theme;
  const styles = createStyles(theme);
  const insets = useSafeAreaInsets();
  const tabBarInset = useTabBarInset();
  const subscriptions = useMySubscriptions();
  const rooms = useRooms();
  const conversations = useConversations();
  const currentUser = useCurrentUser();
  const socket = useSocket(socketAuth);
  // Without an error it is only that nobody has opened it yet (the first render).
  const connectionLost = socket.status === 'closed' && socket.error !== null;
  // Only to give the rooms of outings a title: if one fails its row keeps a generic one.
  const outingIds = useMemo(
    () =>
      rooms.data?.flatMap((room) =>
        room.kind === 'outing' && room.outing_id ? [room.outing_id] : [],
      ) ?? [],
    [rooms.data],
  );
  const outings = useOutingsById(outingIds);
  const [refreshing, setRefreshing] = useState(false);

  const me = currentUser.data;
  const directs =
    conversations.data && me
      ? conversations.data.map((row) => conversationEntry(t, row, me.id))
      : undefined;
  // The private chats are waited for, so the rows do not move once on screen; if they cannot be
  // read the rooms are listed without them, under the alert. It is remembered: a query without
  // data loses its error while it is asked again, and the rooms must not go away meanwhile.
  const [directsFailed, setDirectsFailed] = useState(false);
  if (!directsFailed && (conversations.error || currentUser.error)) setDirectsFailed(true);
  const directsSettled = directs ?? (directsFailed ? [] : undefined);
  const entries =
    subscriptions.data && rooms.data && directsSettled
      ? buildChatList(buildRoomList(subscriptions.data, rooms.data, outings), directsSettled)
      : undefined;
  const error =
    subscriptions.error ?? rooms.error ?? conversations.error ?? (me ? null : currentUser.error);
  const fetching =
    subscriptions.isFetching ||
    rooms.isFetching ||
    conversations.isFetching ||
    currentUser.isFetching;
  // A reload that failed, with the list the person already had still on screen.
  const reloadError = entries && error && !fetching ? error : undefined;
  const emptyMessage = entries?.length === 0 ? t('chat.empty.message') : undefined;
  useAnnounceOnIos(emptyMessage);

  async function reload() {
    await Promise.all([
      subscriptions.refetch(),
      rooms.refetch(),
      conversations.refetch(),
      ...(me ? [] : [currentUser.refetch()]),
    ]);
  }

  async function refresh() {
    setRefreshing(true);
    await reload();
    setRefreshing(false);
  }

  const statusTexts = {
    loadingLabel: t('chat.loading'),
    retry: t('chat.retry'),
    retryHint: t('chat.retryHint'),
  };
  // StatusPanel keeps its own margin of spacing.md: here only the side insets are added.
  // Stryker disable next-line all: safe areas and the room of the tab bar (tested).
  const statusFrame = {
    paddingBottom: tabBarInset,
    paddingLeft: insets.left,
    paddingRight: insets.right,
  };

  let body;
  if (entries && entries.length > 0) {
    const now = new Date();
    body = (
      <FlatList
        testID="chat-rooms-list"
        accessibilityRole="list"
        accessibilityLabel={t('chat.list.label')}
        data={entries}
        keyExtractor={roomEntryId}
        renderItem={({ item }) => {
          const open = () => router.push(roomEntryPath(item));
          return item.kind === 'direct' ? (
            <ConversationRow conversation={item} now={now} onPress={open} />
          ) : (
            <RoomListItem entry={item} now={now} onPress={open} />
          );
        }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void refresh()}
            tintColor={colors.text.primary}
          />
        }
        contentContainerStyle={[
          styles.list,
          // Stryker disable next-line all: safe areas and the room of the tab bar (tested).
          {
            paddingBottom: tabBarInset + spacing.md,
            paddingLeft: insets.left + spacing.md,
            paddingRight: insets.right + spacing.md,
          },
        ]}
      />
    );
  } else if (entries) {
    body = (
      <View
        testID="chat-rooms-empty"
        style={[
          styles.center,
          // Stryker disable next-line all: safe areas and the room of the tab bar (tested).
          {
            paddingBottom: tabBarInset,
            paddingLeft: insets.left + spacing.md,
            paddingRight: insets.right + spacing.md,
          },
        ]}
      >
        <View style={styles.readingColumn}>
          <GlassPanel>
            <View style={styles.emptyContent}>
              <Text accessibilityLiveRegion="polite" style={styles.emptyText}>
                {emptyMessage}
              </Text>
              <GelButton label={t('chat.empty.cta')} onPress={() => router.push('/events')} />
            </View>
          </GlassPanel>
        </View>
      </View>
    );
  } else if (error && !fetching) {
    body = (
      <View testID="chat-rooms-status" style={[styles.fill, statusFrame]}>
        <StatusPanel
          state="error"
          code={error.code}
          onRetry={error.retryable ? () => void reload() : undefined}
          texts={statusTexts}
        />
      </View>
    );
  } else {
    body = (
      <View testID="chat-rooms-status" style={[styles.fill, statusFrame]}>
        <StatusPanel state="loading" texts={statusTexts} />
      </View>
    );
  }

  return (
    <SkyBackground>
      {/* Stryker disable next-line all: safe area under the status bar. */}
      <View style={[styles.fill, { paddingTop: insets.top + spacing.md }]}>
        {/* Stryker disable next-line all: safe areas at the sides. */}
        <View
          style={[
            styles.header,
            { paddingLeft: insets.left + spacing.md, paddingRight: insets.right + spacing.md },
          ]}
        >
          <View style={styles.titleRow}>
            <Text accessibilityRole="header" style={styles.title}>
              {t('chat.title')}
            </Text>
            <UnreadTotal count={directs?.reduce((sum, row) => sum + row.unreadCount, 0)} />
          </View>
          {connectionLost && (
            <View style={styles.notice}>
              <ConnectionClosedNotice onReconnect={socket.reconnect} />
            </View>
          )}
          {reloadError && (
            <View style={styles.notice}>
              <ReloadFailedAlert
                code={reloadError.code}
                onRetry={reloadError.retryable ? () => void reload() : undefined}
              />
            </View>
          )}
          {/* The oldest of the reads: the list is made of all of them. */}
          <UpdatedAt
            at={
              entries
                ? Math.min(
                    subscriptions.dataUpdatedAt,
                    rooms.dataUpdatedAt,
                    ...(directs ? [conversations.dataUpdatedAt] : []),
                  )
                : 0
            }
          />
        </View>
        {body}
      </View>
    </SkyBackground>
  );
}

// Purely visual styles, all from theme tokens. They are left out of mutation testing on
// purpose (convencions/testing.md, «Mutation testing»). The paddings of the safe areas and of
// the tab bar stay in the JSX above, where a test pins them down.
// Stryker disable all
function createStyles({ colors, spacing, typography }: Theme) {
  const column = { width: '100%', alignSelf: 'center', maxWidth: readingMaxWidth } as const;

  return StyleSheet.create({
    fill: { flex: 1 },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    list: { ...column, gap: spacing.md, paddingTop: spacing.md },
    readingColumn: column,
    header: column,
    titleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
    },
    title: { ...typography.headline, flex: 1, color: colors.text.primary },
    notice: { marginTop: spacing.md },
    emptyContent: { gap: spacing.md },
    emptyText: { ...typography.body, color: colors.text.primary },
  });
}
// Stryker restore all
