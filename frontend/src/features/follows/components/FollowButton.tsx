import { UserCheck, UserPlus } from 'phosphor-react-native';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AccessibilityInfo, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { useTheme } from '../../../shared/theme';
import { ConfirmDialog, GelButton, QuietButton } from '../../../shared/ui';
import { useCalmMotion } from '../../../shared/ui/useCalmMotion';
import { useCurrentUser } from '../../auth/hooks/useCurrentUser';
import { hapticSuccess } from '../haptics';
import { type FollowTarget, useFollowState } from '../hooks/useFollowState';

/** How long the satellite takes to go once around the icon, and how long the mark stays. */
const ORBIT_MS = 600;

interface Props {
  user: FollowTarget;
}

// Stryker disable all: decorative geometry and animation of the satellite, nothing observable.
/** A small satellite that goes once around the icon (so-i-moviment.md): decorative and short. */
function Orbit({ size, color }: { size: number; color: string }) {
  const turn = useSharedValue(0);
  useEffect(() => {
    turn.value = withTiming(1, { duration: ORBIT_MS, easing: Easing.out(Easing.cubic) });
  }, [turn]);
  const spin = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value * 360}deg` }] }));
  const dot = size / 4;
  return (
    <Animated.View
      testID="follow-orbit"
      pointerEvents="none"
      style={[styles.orbit, { width: size * 2, height: size * 2 }, spin]}
    >
      <View style={{ width: dot, height: dot, borderRadius: dot / 2, backgroundColor: color }} />
    </Animated.View>
  );
}
// Stryker restore all

/**
 * The «Segueix» button of a user (TG-62). Not following it is the gel action; following it is a
 * quiet pill with a mark (not only colour tells them apart) that asks before stopping. A follow
 * is celebrated with a satellite around the icon and a soft haptic; with reduced motion or a
 * screen reader the satellite is replaced by a still ring, and the announcement says it all.
 */
export function FollowButton({ user }: Props) {
  const { t } = useTranslation();
  const theme = useTheme();
  const calm = useCalmMotion();
  const meId = useCurrentUser(false).data?.id;
  const { isFollowing, isPending, toggle } = useFollowState(user);
  const [confirming, setConfirming] = useState(false);
  const [celebrating, setCelebrating] = useState(false);

  useEffect(() => {
    if (!celebrating) return;
    const timer = setTimeout(() => setCelebrating(false), ORBIT_MS);
    return () => clearTimeout(timer);
  }, [celebrating]);

  if (meId === user.id) return null;

  const name = user.displayName;
  const known = isFollowing !== undefined;
  const size = theme.iconSizes.sm;

  const follow = () => {
    // Stryker disable next-line ConditionalExpression: defensive guard; GelButton ignores taps while busy.
    if (!known) return;
    toggle();
    void hapticSuccess();
    AccessibilityInfo.announceForAccessibility(t('follows.announce.followed', { name }));
    setCelebrating(true);
  };
  const unfollow = () => {
    setConfirming(false);
    toggle();
    AccessibilityInfo.announceForAccessibility(t('follows.announce.unfollowed', { name }));
  };

  const Icon = isFollowing ? UserCheck : UserPlus;
  const icon = (
    // Stryker disable next-line ArrayDeclaration,ObjectLiteral: icon size, visual only.
    <View style={[styles.icon, { width: size, height: size }]}>
      {celebrating && !calm && <Orbit size={size} color={theme.colors.brand} />}
      {celebrating && calm && (
        <View
          testID="follow-done"
          // Stryker disable next-line ArrayDeclaration,ObjectLiteral: ring style, visual only.
          style={[styles.ring, { borderColor: theme.colors.brand, borderRadius: theme.radii.pill }]}
        />
      )}
      <Icon
        size={size}
        weight="bold"
        color={isFollowing ? theme.colors.text.primary : theme.colors.gel.text}
      />
    </View>
  );

  return (
    // Stryker disable next-line ArrayDeclaration,ObjectLiteral: gap, visual only.
    <View style={[styles.root, { gap: theme.spacing.sm }]}>
      {isFollowing ? (
        <QuietButton
          label={t('follows.unfollow.label')}
          accessibilityLabel={t('follows.unfollow.a11y', { name })}
          icon={icon}
          selected
          onPress={() => setConfirming(true)}
        />
      ) : (
        <GelButton
          label={t('follows.follow.label')}
          accessibilityLabel={t('follows.follow.a11y', { name })}
          icon={icon}
          selected={false}
          busy={!known}
          onPress={follow}
        />
      )}
      {isPending && (
        <View accessibilityLiveRegion="polite">
          <Text
            // Stryker disable next-line ArrayDeclaration: caption style, visual only.
            style={[
              theme.typography.caption,
              // Stryker disable next-line ObjectLiteral,StringLiteral: text alignment, visual only.
              { color: theme.colors.text.primary, textAlign: 'center' },
            ]}
          >
            {t('follows.pending')}
          </Text>
        </View>
      )}
      <ConfirmDialog
        visible={confirming}
        title={t('follows.unfollow.confirmTitle', { name })}
        message={t('follows.unfollow.confirmMessage')}
        confirmLabel={t('follows.unfollow.confirm')}
        cancelLabel={t('follows.unfollow.cancel')}
        onConfirm={unfollow}
        onCancel={() => setConfirming(false)}
      />
    </View>
  );
}

// Purely visual styles, all from theme tokens. They are left out of mutation testing on
// purpose (convencions/testing.md, «Mutation testing»). Behaviour stays in the JSX above.
// Stryker disable all
const styles = StyleSheet.create({
  root: { alignItems: 'center' },
  icon: { alignItems: 'center', justifyContent: 'center' },
  orbit: { position: 'absolute', alignItems: 'center' },
  ring: { position: 'absolute', borderWidth: 2 },
});
// Stryker restore all
