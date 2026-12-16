import { CloudCheck } from 'phosphor-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Platform, Pressable, Text, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { tabBarHeight, useTheme } from '../theme';
import { GlassPanel } from './GlassPanel';

const DURATION_MS = 4000;

type Listener = (text: string) => void;

const listeners = new Set<Listener>();

/** Shows `text` in the toast of the app: the ToastHost of the (app) layout (TG-66). */
export function showToast(text: string): void {
  listeners.forEach((listener) => listener(text));
}

interface Shown {
  id: number;
  text: string;
  /** Fading out: gone after the fade, or at once with reduced motion. */
  leaving: boolean;
}

// A newer toast that came meanwhile is left as it is.

/** The toast `id` starts to fade out. */
function startLeaving(id: number) {
  return (current: Shown | null) => (current?.id === id ? { ...current, leaving: true } : current);
}

/** The toast `id` is gone. */
function remove(id: number) {
  return (current: Shown | null) => (current?.id === id ? null : current);
}

/**
 * The toast of the app, in glass at the bottom, over the tab bar and inside the safe area. It goes
 * away by itself after 4 s or when touched; with reduced motion it does not fade. The region is
 * polite and always mounted, so a screen reader says the text without moving the focus (WCAG 2.2
 * AA, 4.1.3); VoiceOver has no live regions, so on iOS it is announced explicitly.
 * `above` puts it just over its parent instead of over the tab bar: the host that a sheet
 * carries inside, so the toast is seen with the sheet open (a Modal covers the host of the layout).
 */
export function ToastHost({ above = false }: { above?: boolean } = {}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const opacity = useSharedValue(0);
  const [toast, setToast] = useState<Shown | null>(null);
  const { spacing, duration } = theme;
  // The 4 s of the toast shown and the fade of the one leaving: touching it ends the first, and
  // unmounting the host ends both.
  const stay = useRef<ReturnType<typeof setTimeout>>(undefined);
  const fading = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(
    () => () => {
      clearTimeout(stay.current);
      clearTimeout(fading.current);
    },
    [],
  );

  useEffect(() => {
    const listener = (text: string) =>
      setToast((current) => ({ id: (current?.id ?? 0) + 1, text, leaving: false }));
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  const leave = useCallback(
    (id: number) => {
      clearTimeout(stay.current);
      if (reduceMotion) return setToast(remove(id));
      setToast(startLeaving(id));
      clearTimeout(fading.current);
      fading.current = setTimeout(() => setToast(remove(id)), duration.fast);
    },
    [reduceMotion, duration.fast],
  );

  const shownId = toast?.id;
  const shownText = toast?.text;
  const leaving = toast?.leaving ?? false;

  useEffect(() => {
    if (shownId === undefined || shownText === undefined) return;
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(shownText);
    stay.current = setTimeout(() => leave(shownId), DURATION_MS);
    return () => clearTimeout(stay.current);
  }, [shownId, shownText, leave]);

  // In when it comes, out when it leaves; with reduced motion, no fade.
  useEffect(() => {
    if (shownId === undefined) return;
    const target = leaving ? 0 : 1;
    opacity.value = reduceMotion
      ? target
      : withTiming(target, { duration: leaving ? duration.fast : duration.base });
  }, [shownId, leaving, reduceMotion, opacity, duration.fast, duration.base]);

  const fade = useAnimatedStyle(() => ({ opacity: opacity.value }));

  return (
    <View
      accessibilityLiveRegion="polite"
      role="status"
      pointerEvents="box-none"
      style={
        above
          ? { position: 'absolute', left: 0, right: 0, bottom: '100%', paddingBottom: spacing.sm }
          : {
              position: 'absolute',
              left: insets.left + spacing.md,
              right: insets.right + spacing.md,
              // Over the tab bar of the (app) layout, which has this height.
              bottom: tabBarHeight(insets.bottom) + spacing.sm,
            }
      }
    >
      {toast && (
        <Animated.View key={toast.id} style={fade}>
          <Pressable onPress={() => leave(toast.id)}>
            <GlassPanel>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm }}>
                <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                  <CloudCheck size={theme.iconSizes.md} color={theme.colors.text.primary} />
                </View>
                <Text
                  style={[theme.typography.body, { flex: 1, color: theme.colors.text.primary }]}
                >
                  {toast.text}
                </Text>
              </View>
            </GlassPanel>
          </Pressable>
        </Animated.View>
      )}
    </View>
  );
}
