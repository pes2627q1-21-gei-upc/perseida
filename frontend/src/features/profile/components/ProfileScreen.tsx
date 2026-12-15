import { Bell, CaretRight, Compass, User } from 'phosphor-react-native';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppError, errorMessage } from '../../../shared/errors';
import { UpdatedAt } from '../../../shared/offline/UpdatedAt';
import { safeHttpsUrl } from '../../../shared/security/safeUrl';
import { fontFamilies, readingMaxWidth, type Theme, touch, useTheme } from '../../../shared/theme';
import { GelButton, GlassPanel, QuietButton, SkyBackground } from '../../../shared/ui';
import { AchievementsSection } from '../../achievements';
import { LogoutButton } from '../../auth/components/LogoutButton';
import { useMyFollowCounts } from '../../follows/hooks/useMyFollowCounts';
import { LanguageMenu } from '../../language';
import { useTabBarInset } from '../../navigation/useTabBarInset';
import { useUserProfile } from '../hooks/useUserProfile';
import { memberSinceDate } from '../memberSince';
import { ThemeModeCard } from './ThemeModeCard';

export function ProfileScreen() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const styles = createStyles(theme);
  const insets = useSafeAreaInsets();
  const tabBarInset = useTabBarInset();
  const { data, dataUpdatedAt, isLoading, isError, error, refetch } = useUserProfile();
  const [photoFailed, setPhotoFailed] = useState(false);
  // Only plain https avatars reach <Image> (ADR-0024); anything else shows the initials.
  const photo = photoFailed ? null : safeHttpsUrl(data?.avatar_url);

  const initials = data?.display_name
    ? data.display_name
        .trim()
        .split(/\s+/)
        .map((part) => part[0])
        .join('')
        .slice(0, 2)
        .toUpperCase()
    : 'U';

  // A role the app does not know yet is not shown, never as the raw value.
  const roleKey = data ? `profile.role.${data.role}` : '';
  const roleText = data && i18n.exists(roleKey) ? t(roleKey) : '';

  // Stryker disable next-line StringLiteral: only read once `data` exists, so the fallback never shows.
  const memberSince = data ? memberSinceDate(data.created_at, i18n.language) : '';

  const errorText =
    error instanceof AppError
      ? errorMessage(t, error.code, error.retryable)
      : t('errors.INTERNAL_ERROR');

  return (
    <SkyBackground>
      <ScrollView
        testID="profile-scroll"
        contentContainerStyle={[
          styles.scroll,
          {
            // Stryker disable next-line ArithmeticOperator: visual spacing under the status bar.
            paddingTop: insets.top + theme.spacing.lg,
            paddingBottom: tabBarInset + theme.spacing.lg,
          },
        ]}
        // Stryker disable next-line BooleanLiteral: visual only.
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.container}>
          <Text accessibilityRole="header" style={styles.screenTitle}>
            {t('profile.title')}
          </Text>
          {data && <UpdatedAt at={dataUpdatedAt} />}

          {isLoading && (
            <GlassPanel>
              <View style={styles.loading}>
                <ActivityIndicator
                  accessibilityRole="progressbar"
                  // Stryker disable next-line StringLiteral: spinner size, visual only.
                  size="large"
                  color={theme.colors.brand}
                />
                <Text accessibilityLiveRegion="polite" style={styles.secondaryText}>
                  {t('profile.loading')}
                </Text>
              </View>
            </GlassPanel>
          )}

          {isError && (
            <GlassPanel>
              <View style={styles.error}>
                <Text
                  accessibilityRole="alert"
                  accessibilityLiveRegion="polite"
                  style={styles.errorText}
                >
                  {errorText}
                </Text>
                <GelButton
                  label={t('profile.retry')}
                  accessibilityHint={t('profile.retryHint')}
                  onPress={() => void refetch()}
                />
              </View>
            </GlassPanel>
          )}

          {data && (
            <>
              <GlassPanel>
                <View style={styles.identity}>
                  <LanguageMenu />
                  <View
                    testID="profile-avatar"
                    // Decorative: the name below already identifies the user (WCAG 1.1.1).
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants"
                    style={styles.avatar}
                  >
                    {photo ? (
                      <Image
                        testID="profile-avatar-image"
                        source={{ uri: photo }}
                        onError={() => setPhotoFailed(true)}
                        style={styles.avatarImage}
                      />
                    ) : (
                      <Text style={styles.initials}>{initials}</Text>
                    )}
                  </View>

                  <Text accessibilityRole="header" style={styles.name}>
                    {/* Without a profile name, the email names the account (once). */}
                    {data.display_name ?? data.email}
                  </Text>

                  {/* The followers and the followed, with the way to their lists (TG-62). */}
                  <FollowCounts userId={data.id} />

                  {data.display_name ? <Text style={styles.email}>{data.email}</Text> : null}

                  {memberSince ? (
                    <Text style={styles.memberSince}>
                      {t('profile.memberSince', { date: memberSince })}
                    </Text>
                  ) : null}

                  <View style={styles.chips}>
                    {roleText ? (
                      <View style={styles.chip}>
                        <User
                          size={theme.typography.caption.lineHeight}
                          color={theme.colors.brand}
                          // Stryker disable next-line StringLiteral: icon weight, visual only.
                          weight="bold"
                        />
                        <Text style={styles.roleText}>{roleText}</Text>
                      </View>
                    ) : null}
                  </View>
                </View>
              </GlassPanel>

              {/* Only the badges already unlocked: progress and locked ones are in «Fites» (TG-861). */}
              <AchievementsSection withViewMore={false} />

              <NotificationsCard />

              <ThemeModeCard />

              <View style={styles.logout}>
                <QuietButton
                  label={t('feed.shortcuts.outingsTitle')}
                  accessibilityHint={t('feed.shortcuts.outingsHint')}
                  onPress={() => router.push('/outings')}
                  icon={
                    <View
                      accessibilityElementsHidden
                      importantForAccessibility="no-hide-descendants"
                    >
                      <Compass size={theme.iconSizes.md} color={theme.colors.text.primary} />
                    </View>
                  }
                />
                <LogoutButton />
              </View>
            </>
          )}
        </View>
      </ScrollView>
    </SkyBackground>
  );
}

/** The way to the notification preferences (TG-74), as one more card of the profile (TG-882). */
function NotificationsCard() {
  const { t } = useTranslation();
  const theme = useTheme();
  const styles = createStyles(theme);
  const router = useRouter();
  const title = t('notifications.profileButton');

  return (
    <GlassPanel>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={title}
        onPress={() => router.push('/notification-preferences')}
        style={({ pressed }) => [styles.cardRow, pressed && styles.cardPressed]}
      >
        {/* Decorative: the name above says where it leads. */}
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Bell size={theme.iconSizes.md} color={theme.colors.brand} />
        </View>
        <Text style={[styles.cardTitle, styles.cardText]}>{title}</Text>
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <CaretRight size={theme.iconSizes.md} color={theme.colors.text.secondary} />
        </View>
      </Pressable>
    </GlassPanel>
  );
}

/**
 * The followers and the followed of the user (TG-62): two links to their lists. Nothing is shown
 * while the counters are not known (never a false zero) or if they fail: the rest of the profile
 * stays as it is.
 */
function FollowCounts({ userId }: { userId: string }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const styles = createStyles(theme);
  const router = useRouter();
  const counts = useMyFollowCounts().data;
  if (typeof counts?.followers !== 'number' || typeof counts.following !== 'number') return null;

  const links = [
    { tab: 'followers', text: t('follows.counts.followers', { count: counts.followers }) },
    { tab: 'following', text: t('follows.counts.following', { count: counts.following }) },
  ] as const;

  return (
    <View style={styles.countLinks}>
      {links.map(({ tab, text }) => (
        <Pressable
          key={tab}
          accessibilityRole="link"
          accessibilityLabel={text}
          onPress={() => router.push({ pathname: '/follows/[id]', params: { id: userId, tab } })}
          style={styles.countLink}
        >
          {/* Underlined, so it is not told apart from the plain text by colour alone. */}
          <Text style={styles.countText}>{text}</Text>
        </Pressable>
      ))}
    </View>
  );
}

// Purely visual styles, all from theme tokens. They are left out of mutation testing on
// purpose: a changed padding or colour is not behaviour a unit test should pin down
// (convencions/testing.md, «Mutation testing»). Behaviour stays in the JSX above.
// Stryker disable all
function createStyles({ colors, radii, spacing, typography }: Theme) {
  const glassChip = {
    borderWidth: 1,
    borderColor: colors.surface.glassBorder,
    backgroundColor: colors.surface.onGlass,
    borderRadius: radii.pill,
  };
  const centered = { alignItems: 'center', justifyContent: 'center' } as const;

  return StyleSheet.create({
    scroll: { alignItems: 'center', paddingHorizontal: spacing.md },
    container: { width: '100%', maxWidth: readingMaxWidth, gap: spacing.md },
    screenTitle: {
      ...typography.headline,
      color: colors.text.primary,
      alignSelf: 'center',
      marginBottom: spacing.xs,
    },
    loading: { ...centered, gap: spacing.sm, paddingVertical: spacing.xl },
    error: { ...centered, gap: spacing.md, paddingVertical: spacing.md },
    errorText: { ...typography.body, color: colors.text.primary, textAlign: 'center' },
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
    initials: { ...typography.title, color: colors.brand },
    name: { ...typography.title, color: colors.text.primary, textAlign: 'center' },
    email: { ...typography.body, color: colors.text.secondary, textAlign: 'center' },
    memberSince: { ...typography.caption, color: colors.text.secondary, textAlign: 'center' },
    chips: { ...centered, flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
    chip: {
      ...glassChip,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.xs,
    },
    roleText: { ...typography.caption, fontFamily: fontFamilies.sansSemiBold, color: colors.brand },
    secondaryText: { ...typography.body, color: colors.text.secondary },
    countLinks: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'space-around',
      gap: spacing.md,
    },
    countLink: { ...centered, minHeight: touch.min, paddingHorizontal: spacing.sm },
    countText: {
      ...typography.bodyStrong,
      color: colors.text.primary,
      textDecorationLine: 'underline',
    },
    logout: { ...centered, gap: spacing.sm, marginTop: spacing.sm },
    cardRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      minHeight: touch.min,
      borderRadius: radii.sm,
    },
    cardPressed: { backgroundColor: colors.surface.onGlass },
    cardText: { flex: 1 },
    cardTitle: { ...typography.bodyStrong, color: colors.text.primary },
  });
}
// Stryker restore all
