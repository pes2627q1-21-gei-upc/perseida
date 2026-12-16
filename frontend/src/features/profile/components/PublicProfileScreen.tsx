import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppError, errorMessage } from '../../../shared/errors';
import { avatarSizes, breakpoints, type Theme, touch, useTheme } from '../../../shared/theme';
import {
  Avatar,
  GelButton,
  GlassPanel,
  SkyBackground,
  StatusPanel,
  TopBar,
} from '../../../shared/ui';
import { useOpenConversation } from '../../direct-chat/hooks/useDirectChat';
import { FollowButton } from '../../follows/components/FollowButton';
import { usePublicUser } from '../hooks/usePublicUser';
import { useUserProfile } from '../hooks/useUserProfile';
import { memberSinceDate } from '../memberSince';

interface Props {
  userId: string;
  onBack: () => void;
  /** Goes to the conversation the button opened or created. */
  onOpenConversation: (conversationId: string) => void;
}

/**
 * The public profile of another user (TG-669): name, avatar and since when they are a member,
 * nothing else, and the button that opens a direct conversation with them. The button is not
 * offered on my own profile.
 */
export function PublicProfileScreen({ userId, onBack, onOpenConversation }: Props) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const styles = createStyles(theme);
  const insets = useSafeAreaInsets();
  const profile = usePublicUser(userId);
  const me = useUserProfile();
  const router = useRouter();
  const open = useOpenConversation();
  const [barBottom, setBarBottom] = useState(0);
  const [openError, setOpenError] = useState<string | null>(null);

  const texts = {
    loadingLabel: t('profile.public.loading'),
    retry: t('profile.retry'),
    retryHint: t('profile.retryHint'),
  };

  async function sendMessage() {
    setOpenError(null);
    try {
      const conversation = await open.mutateAsync(userId);
      onOpenConversation(conversation.id);
    } catch (error) {
      setOpenError(
        error instanceof AppError
          ? errorMessage(t, error.code, error.retryable)
          : t('errors.INTERNAL_ERROR'),
      );
    }
  }

  const user = profile.data;
  const name = user?.display_name ?? t('profile.public.unknownUser');
  // Stryker disable next-line StringLiteral: only read once `user` exists, so the fallback never shows.
  const memberSince = user ? memberSinceDate(user.created_at, i18n.language) : '';
  const counts =
    user && typeof user.followers_count === 'number' && typeof user.following_count === 'number'
      ? ([
          {
            tab: 'followers',
            text: t('follows.counts.followers', { count: user.followers_count }),
          },
          {
            tab: 'following',
            text: t('follows.counts.following', { count: user.following_count }),
          },
        ] as const)
      : null;
  // `me.data` is required on purpose: until it is known whose profile this is, the button stays
  // hidden, so it is never offered on my own profile for a moment (nor if my session fails).
  const canMessage = user !== undefined && me.data !== undefined && me.data.id !== user.id;

  let content;
  if (profile.isError) {
    content = (
      <StatusPanel
        state="error"
        code={profile.error instanceof AppError ? profile.error.code : 'INTERNAL_ERROR'}
        onRetry={profile.error?.retryable ? () => void profile.refetch() : undefined}
        texts={texts}
      />
    );
  } else if (!user) {
    content = <StatusPanel state="loading" texts={texts} />;
  } else {
    content = (
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + theme.spacing.lg }]}
      >
        <View style={styles.container}>
          <GlassPanel>
            <View style={styles.identity}>
              <Avatar
                testID="public-profile-avatar"
                uri={user.avatar_url}
                name={user.display_name ?? ''}
                size={avatarSizes.profile}
              />
              <Text accessibilityRole="header" style={styles.name}>
                {name}
              </Text>
              {memberSince ? (
                <Text style={styles.memberSince}>
                  {t('profile.memberSince', { date: memberSince })}
                </Text>
              ) : null}
              {counts && (
                <View style={styles.counts}>
                  {counts.map(({ tab, text }) => (
                    <Pressable
                      key={tab}
                      accessibilityRole="link"
                      accessibilityLabel={text}
                      onPress={() =>
                        router.push({ pathname: '/follows/[id]', params: { id: userId, tab } })
                      }
                      style={styles.countLink}
                    >
                      {/* Underlined, so it is not told apart from the plain text by colour alone. */}
                      <Text style={styles.count}>{text}</Text>
                    </Pressable>
                  ))}
                </View>
              )}
            </View>
          </GlassPanel>
          {canMessage && (
            <View style={styles.action}>
              <FollowButton user={{ id: userId, displayName: user.display_name ?? '' }} />
              <GelButton
                label={t('profile.public.sendMessage')}
                accessibilityHint={t('profile.public.sendMessageHint', { name })}
                busy={open.isPending}
                onPress={() => void sendMessage()}
              />
              {openError && (
                <Text
                  accessibilityRole="alert"
                  accessibilityLiveRegion="polite"
                  style={styles.errorText}
                >
                  {openError}
                </Text>
              )}
            </View>
          )}
        </View>
      </ScrollView>
    );
  }

  return (
    <SkyBackground>
      <TopBar
        title={t('profile.public.title')}
        testID="public-profile-top-bar"
        onBack={onBack}
        onLayout={setBarBottom}
      />
      <View style={{ flex: 1, paddingTop: barBottom }}>{content}</View>
    </SkyBackground>
  );
}

// Purely visual styles, all from theme tokens. They are left out of mutation testing on
// purpose (convencions/testing.md, «Mutation testing»). Behaviour stays in the JSX above.
// Stryker disable all
function createStyles({ colors, spacing, typography }: Theme) {
  const centered = { alignItems: 'center', justifyContent: 'center' } as const;
  return StyleSheet.create({
    scroll: { alignItems: 'center', paddingHorizontal: spacing.md, paddingTop: spacing.md },
    container: { width: '100%', maxWidth: breakpoints.phone, gap: spacing.md },
    identity: { ...centered, gap: spacing.sm, paddingVertical: spacing.sm },
    name: { ...typography.title, color: colors.text.primary, textAlign: 'center' },
    memberSince: { ...typography.caption, color: colors.text.secondary, textAlign: 'center' },
    counts: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: spacing.md },
    countLink: { ...centered, minHeight: touch.min, paddingHorizontal: spacing.sm },
    count: {
      ...typography.bodyStrong,
      color: colors.text.primary,
      textDecorationLine: 'underline',
    },
    action: { ...centered, gap: spacing.sm },
    errorText: { ...typography.body, color: colors.text.primary, textAlign: 'center' },
  });
}
// Stryker restore all
