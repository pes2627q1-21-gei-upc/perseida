import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppError, errorMessage } from '../../../shared/errors';
import { avatarSizes, readingMaxWidth, springs, type Theme, useTheme } from '../../../shared/theme';
import { Avatar, GlassPanel, QuietButton } from '../../../shared/ui';
import { ToastHost } from '../../../shared/ui/Toast';
import { useCalmMotion } from '../../../shared/ui/useCalmMotion';
import { usePublicUser } from '../../profile/hooks/usePublicUser';
import { FollowButton } from './FollowButton';

/** The user a card is opened for: all the card needs to know before their profile has loaded. */
export interface QuickCardUser {
  id: string;
  name: string;
}

interface Props {
  /** The user to show; without one the card is closed and loads nothing. */
  user: QuickCardUser | null;
  onClose: () => void;
}

/**
 * The quick card of a user (TG-62): a glass sheet at the bottom of the screen with their avatar,
 * name, counters and the follow button, and a way to their full profile. A Modal, like
 * AchievementDialog, so the focus goes into it and the back button or Escape close it. The name
 * and the actions are there from the first frame; only the counters wait for the profile.
 */
export function UserQuickCard({ user, onClose }: Props) {
  const { spacing } = useTheme();
  const styles = createStyles(useTheme());
  const insets = useSafeAreaInsets();

  return (
    <Modal
      testID="user-quick-card-modal"
      visible={user !== null}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View
        style={[
          styles.veil,
          // Above the home indicator and clear of a notch or of the bars of a landscape phone.
          {
            paddingBottom: Math.max(spacing.md, insets.bottom),
            paddingLeft: Math.max(spacing.md, insets.left),
            paddingRight: Math.max(spacing.md, insets.right),
          },
        ]}
      >
        {/* Tap outside to close: a second way, not the only one (the «Tanca» button is). */}
        <Pressable
          accessible={false}
          importantForAccessibility="no"
          onPress={onClose}
          style={StyleSheet.absoluteFill}
        />
        {user ? <Sheet key={user.id} user={user} onClose={onClose} /> : null}
      </View>
    </Modal>
  );
}

/** The sheet rises a little with a soft spring; with reduced motion it is simply there. */
function useRise(distance: number) {
  const calm = useCalmMotion();
  const offset = useSharedValue(calm ? 0 : distance);
  useEffect(() => {
    if (calm) {
      offset.value = 0;
      return;
    }
    // Stryker disable next-line all: the spring is not observable under Jest (the mock lands at once).
    offset.value = withSpring(0, springs.sheet);
  }, [calm, offset]);
  return useAnimatedStyle(() => ({ transform: [{ translateY: offset.value }] }));
}

/** The card grows up to this share of the window, then it scrolls (big text sizes, landscape). */
const MAX_HEIGHT_SHARE = 0.8;

function Sheet({ user, onClose }: { user: QuickCardUser; onClose: () => void }) {
  const { t } = useTranslation();
  const router = useRouter();
  const { height } = useWindowDimensions();
  const theme = useTheme();
  const styles = createStyles(theme);
  const rise = useRise(theme.spacing.xl);
  const profile = usePublicUser(user.id);
  const data = profile.data;

  const counts =
    data && typeof data.followers_count === 'number' && typeof data.following_count === 'number'
      ? [
          t('follows.counts.followers', { count: data.followers_count }),
          t('follows.counts.following', { count: data.following_count }),
        ]
      : null;
  // What is not an error of the app (a bug, a crash) says nothing about itself: generic, no retry.
  const failure = profile.isError && profile.error instanceof AppError ? profile.error : null;
  const errorText = profile.isError
    ? errorMessage(t, failure?.code ?? 'INTERNAL_ERROR', failure?.retryable ?? false)
    : null;
  // Final (the user does not exist any more): there is nothing to follow nor a profile to see.
  const isFinal = failure !== null && !failure.retryable;

  const viewProfile = () => {
    onClose();
    // `navigate`: from their own profile it does not pile the same one up.
    router.navigate({ pathname: '/users/[id]', params: { id: user.id } });
  };

  return (
    <Animated.View
      accessibilityViewIsModal
      accessibilityLabel={t('follows.card.title', { name: user.name })}
      style={[styles.sheet, rise]}
    >
      {/* The modal covers the host of the layout: a toast (a failed follow) is shown from in here. */}
      <ToastHost above />
      <GlassPanel>
        <ScrollView
          testID="user-quick-card-content"
          style={{ maxHeight: height * MAX_HEIGHT_SHARE }}
          contentContainerStyle={styles.content}
        >
          <Avatar
            testID="user-quick-card-avatar"
            uri={data?.avatar_url}
            name={user.name}
            size={avatarSizes.profile}
          />
          <Text accessibilityRole="header" style={styles.name}>
            {user.name}
          </Text>
          {counts && (
            // One single element for a screen reader: «3 seguidors, 2 seguits».
            <View accessible accessibilityLabel={counts.join(', ')} style={styles.counts}>
              {counts.map((text) => (
                <Text key={text} style={styles.count}>
                  {text}
                </Text>
              ))}
            </View>
          )}
          {profile.isPending && (
            <ActivityIndicator
              color={theme.colors.text.primary}
              accessibilityLabel={t('profile.public.loading')}
            />
          )}
          {errorText !== null && (
            <View style={styles.failure}>
              <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>
                {errorText}
              </Text>
              {failure?.retryable ? (
                <QuietButton
                  label={t('profile.retry')}
                  accessibilityHint={t('profile.retryHint')}
                  onPress={() => void profile.refetch()}
                />
              ) : null}
            </View>
          )}
          {!isFinal && <FollowButton user={{ id: user.id, displayName: user.name }} onGlass />}
          <View style={styles.actions}>
            {!isFinal && (
              <QuietButton label={t('follows.card.viewProfile')} onPress={viewProfile} />
            )}
            <QuietButton label={t('follows.card.close')} onPress={onClose} />
          </View>
        </ScrollView>
      </GlassPanel>
    </Animated.View>
  );
}

// Purely visual styles from theme tokens, left out of mutation testing (convencions/testing.md).
// Stryker disable all
function createStyles({ colors, spacing, typography }: Theme) {
  return StyleSheet.create({
    veil: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'flex-end',
      backgroundColor: colors.surface.scrim,
      padding: spacing.md,
    },
    sheet: { width: '100%', maxWidth: readingMaxWidth },
    content: { alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm },
    name: { ...typography.title, color: colors.text.primary, textAlign: 'center' },
    counts: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: spacing.md },
    count: { ...typography.bodyStrong, color: colors.text.primary },
    failure: { alignItems: 'center', gap: spacing.sm },
    error: { ...typography.body, color: colors.text.primary, textAlign: 'center' },
    actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: spacing.sm },
  });
}
// Stryker restore all
