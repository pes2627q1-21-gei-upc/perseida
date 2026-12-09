import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppError, errorMessage } from '../../../shared/errors';
import { safeHttpsUrl } from '../../../shared/security/safeUrl';
import { breakpoints, type Theme, touch, useTheme } from '../../../shared/theme';
import { GelButton, GlassPanel, SkyBackground, StatusPanel, TopBar } from '../../../shared/ui';
import { initialOf } from '../../direct-chat/conversationRow';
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
  const open = useOpenConversation();
  const [barBottom, setBarBottom] = useState(0);
  const [photoFailed, setPhotoFailed] = useState(false);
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
  // Only plain https avatars reach <Image> (ADR-0024); anything else shows the initial.
  const photo = photoFailed ? null : safeHttpsUrl(user?.avatar_url);
  // Stryker disable next-line StringLiteral: only read once `user` exists, so the fallback never shows.
  const memberSince = user ? memberSinceDate(user.created_at, i18n.language) : '';
  // `me.data` is required on purpose: until it is known whose profile this is, the button stays
  // hidden, so it is never offered on my own profile for a moment (nor if my session fails).
  const counts =
    user && typeof user.followers_count === 'number' && typeof user.following_count === 'number'
      ? [
          t('follows.counts.followers', { count: user.followers_count }),
          t('follows.counts.following', { count: user.following_count }),
        ]
      : null;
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
              <View
                testID="public-profile-avatar"
                // Decorative: the name below already identifies the user (WCAG 1.1.1).
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={styles.avatar}
              >
                {photo ? (
                  <Image
                    testID="public-profile-avatar-image"
                    source={{ uri: photo }}
                    onError={() => setPhotoFailed(true)}
                    style={styles.avatarImage}
                  />
                ) : (
                  <Text style={styles.initial}>{initialOf(user.display_name ?? '')}</Text>
                )}
              </View>
              <Text accessibilityRole="header" style={styles.name}>
                {name}
              </Text>
              {memberSince ? (
                <Text style={styles.memberSince}>
                  {t('profile.memberSince', { date: memberSince })}
                </Text>
              ) : null}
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
            </View>
          </GlassPanel>
          {canMessage && (
            <View style={styles.action}>
              <FollowButton user={{ id: userId, displayName: name }} />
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
function createStyles({ colors, radii, spacing, typography }: Theme) {
  const centered = { alignItems: 'center', justifyContent: 'center' } as const;
  return StyleSheet.create({
    scroll: { alignItems: 'center', paddingHorizontal: spacing.md, paddingTop: spacing.md },
    container: { width: '100%', maxWidth: breakpoints.phone, gap: spacing.md },
    identity: { ...centered, gap: spacing.sm, paddingVertical: spacing.sm },
    avatar: {
      ...centered,
      width: touch.min * 1.5,
      height: touch.min * 1.5,
      borderRadius: radii.pill,
      borderWidth: 2,
      borderColor: colors.surface.glassBorder,
      backgroundColor: colors.surface.glassSolid,
      overflow: 'hidden',
      marginBottom: spacing.xs,
    },
    avatarImage: { width: '100%', height: '100%' },
    initial: { ...typography.title, color: colors.brand },
    name: { ...typography.title, color: colors.text.primary, textAlign: 'center' },
    memberSince: { ...typography.caption, color: colors.text.secondary, textAlign: 'center' },
    counts: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: spacing.md },
    count: { ...typography.bodyStrong, color: colors.text.primary },
    action: { ...centered, gap: spacing.sm },
    errorText: { ...typography.body, color: colors.text.primary, textAlign: 'center' },
  });
}
// Stryker restore all
