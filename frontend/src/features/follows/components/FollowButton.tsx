import { UserCheck, UserPlus } from 'phosphor-react-native';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AccessibilityInfo, Platform, type Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { moveFocusTo } from '../../../shared/a11y/moveFocusTo';
import { useTheme } from '../../../shared/theme';
import { ConfirmDialog, GelButton, GlassPanel, QuietButton } from '../../../shared/ui';
import { useCalmMotion } from '../../../shared/ui/useCalmMotion';
import { useCurrentUser } from '../../auth/hooks/useCurrentUser';
import { hapticSuccess } from '../haptics';
import { type FollowTarget, useFollowState } from '../hooks/useFollowState';

/** How long the satellite takes to go once around the icon, and how long the mark stays. */
const ORBIT_MS = 600;

interface Props {
  user: FollowTarget;
  /** On a surface that is glass already (the quick card): «Deixa de seguir» adds no glass of its own. */
  onGlass?: boolean;
}

// Stryker disable all: decorative geometry and animation of the satellite, nothing observable.
/** A small satellite that goes once around the icon (so-i-moviment.md): decorative and short. */
function Orbit({ size, color }: { size: number; color: string }) {
  const turn = useSharedValue(0);
  useEffect(() => {
    turn.value = withTiming(1, { duration: ORBIT_MS, easing: Easing.out(Easing.cubic) });
  }, [turn]);
  // Only transform and opacity, no state per frame: it fades in at the start and out at the end,
  // so the satellite does not pop in and out.
  const spin = useAnimatedStyle(() => ({
    transform: [{ rotate: `${turn.value * 360}deg` }],
    opacity: interpolate(turn.value, [0, 0.15, 0.7, 1], [0, 1, 1, 0]),
  }));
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
export function FollowButton({ user, onGlass = false }: Props) {
  const { t } = useTranslation();
  const theme = useTheme();
  const calm = useCalmMotion();
  // Who the session user is: read here from the same cached read the follows hook uses (not from
  // the profile screen's own read of the profile), so the button hides on its own whatever screen
  // it is drawn in.
  const meId = useCurrentUser(false).data?.id;
  const { isFollowing, isPending, isUnavailable, retry, toggle } = useFollowState(user);
  const [confirming, setConfirming] = useState(false);
  const [celebrating, setCelebrating] = useState(false);
  const followRef = useRef<ComponentRef<typeof Pressable>>(null);
  const unfollowRef = useRef<ComponentRef<typeof Pressable>>(null);
  const lastFollowing = useRef(isFollowing);

  // «Segueix» and «Deixa de seguir» are two different buttons: the one that had the focus is
  // removed when it turns into the other, so the focus goes back to the new one (WCAG 2.4.3).
  useEffect(() => {
    const before = lastFollowing.current;
    lastFollowing.current = isFollowing;
    if (before === undefined || isFollowing === undefined || before === isFollowing) return;
    const node = (isFollowing ? unfollowRef : followRef).current;
    if (!node) return;
    // Also on the web: findNodeHandle gives nothing under the new architecture (see moveFocusTo).
    moveFocusTo(node);
  }, [isFollowing]);

  // The note under the button: a follow waiting for connection, or the list that could not be read.
  const note = isPending
    ? t('follows.pending')
    : isUnavailable
      ? t('follows.unavailable')
      : undefined;
  useEffect(() => {
    // Android and the web read the polite live region by themselves; iOS needs an announcement.
    if (note && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(note);
  }, [note]);

  useEffect(() => {
    if (!celebrating) return;
    const timer = setTimeout(() => setCelebrating(false), ORBIT_MS);
    return () => clearTimeout(timer);
  }, [celebrating]);

  if (meId === user.id) return null;

  // Without a name, a translated one for the labels only: the name stored in the outbox stays as it is.
  const name = user.displayName || t('profile.public.unknownUser');
  const size = theme.iconSizes.sm;
  // The still ring goes round the icon, as far as the satellite does.
  const ringSize = size * 2;

  const follow = () => {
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
    // Stryker disable next-line ArrayDeclaration,ObjectLiteral: icon box, visual only.
    <View style={[styles.icon, { width: size, height: size }]}>
      {celebrating && !calm && <Orbit size={size} color={theme.colors.brand} />}
      {celebrating && calm && (
        <View
          testID="follow-done"
          pointerEvents="none"
          style={[
            styles.ring,
            {
              width: ringSize,
              height: ringSize,
              borderColor: theme.colors.brand,
              borderRadius: theme.radii.pill,
            },
          ]}
        />
      )}
      <Icon
        size={size}
        weight="bold"
        color={isFollowing ? theme.colors.text.primary : theme.colors.gel.text}
      />
    </View>
  );

  const unfollowButton = (
    <QuietButton
      buttonRef={unfollowRef}
      label={t('follows.unfollow.label')}
      accessibilityLabel={t('follows.unfollow.a11y', { name })}
      icon={icon}
      onPress={() => setConfirming(true)}
    />
  );

  return (
    // Stryker disable next-line ArrayDeclaration,ObjectLiteral: gap, visual only.
    <View style={[styles.root, { gap: theme.spacing.sm }]}>
      {isFollowing ? (
        // On glass: the quiet button has no background of its own and its text would not reach
        // 4.5:1 over the warm horizon at dusk (measured: 1.89:1 to 2.33:1); on the glass it is 7.39:1.
        // Already on glass (the quick card), a second panel would only show as a dark box with a glow.
        onGlass ? (
          unfollowButton
        ) : (
          <GlassPanel>
            <View style={{ padding: theme.spacing.xs }}>{unfollowButton}</View>
          </GlassPanel>
        )
      ) : (
        <GelButton
          buttonRef={followRef}
          label={t('follows.follow.label')}
          accessibilityLabel={t('follows.follow.a11y', { name })}
          icon={icon}
          busy={isFollowing === undefined && !isUnavailable}
          disabled={isUnavailable}
          onPress={follow}
        />
      )}
      {note && (
        // Same reason as above: the note is on glass, never on the bare sky.
        <GlassPanel>
          <View
            accessibilityLiveRegion="polite"
            // Stryker disable next-line ArrayDeclaration,ObjectLiteral: note spacing, visual only.
            style={[styles.note, { padding: theme.spacing.sm, gap: theme.spacing.sm }]}
          >
            <Text
              // Stryker disable next-line ArrayDeclaration: caption style, visual only.
              style={[
                theme.typography.caption,
                // Stryker disable next-line ObjectLiteral,StringLiteral: text alignment, visual only.
                { color: theme.colors.text.primary, textAlign: 'center' },
              ]}
            >
              {note}
            </Text>
            {isUnavailable && !isPending && (
              <QuietButton label={t('follows.retry')} onPress={retry} />
            )}
          </View>
        </GlassPanel>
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
  note: { alignItems: 'center' },
});
// Stryker restore all
