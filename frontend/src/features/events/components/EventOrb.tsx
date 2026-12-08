import { LinearGradient } from 'expo-linear-gradient';
import { Binoculars, Moon, RocketLaunch, ShootingStar, Sun } from 'phosphor-react-native';
import { StyleSheet, View } from 'react-native';

import { useTheme } from '../../../shared/theme';
import type { EventCategory } from '../api/getEvents';
import { MARKER_SIZE, markerPalette } from './markerIcon';

const ICONS = {
  lunar: Moon,
  solar: Sun,
  meteor_shower: ShootingStar,
  launch: RocketLaunch,
  // The outings of the chat list (TG-668) wear the binoculars of their marker on the map.
  outing: Binoculars,
};

interface Props {
  category: EventCategory | 'outing';
  /** Happening now: a still ring of light (the moving halo lives only on the map). */
  active: boolean;
  /** Side of the whole orb (halo ring included). The marker of the map by default (TG-55: the hero grows it). */
  size?: number;
}

/**
 * The glass orb of a category, as on the map, with the same gloss. Decorative: the row says
 * what it is.
 */
export function EventOrb({ category, active, size = MARKER_SIZE }: Props) {
  const { colors, iconSizes } = useTheme();
  const palette = markerPalette(colors);
  const Icon = ICONS[category];
  const orb = size - 8;
  // Icon and halo keep the proportions of the marker of the map as the orb grows.
  const scale = size / MARKER_SIZE;

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID="event-orb"
      style={[styles.box, { width: size, height: size }]}
    >
      {active && (
        <View
          testID="event-orb-ring"
          style={[styles.ring, { width: size, height: size, borderColor: palette.glow }]}
        />
      )}
      <View
        style={[
          styles.orb,
          {
            width: orb,
            height: orb,
            backgroundColor: palette.orb,
            borderColor: palette.rim,
            boxShadow: `0 0 ${14 * scale}px ${palette.glow}99`,
          },
        ]}
      >
        <Icon size={iconSizes.md * scale} color={palette.icon} />
        <LinearGradient colors={palette.gloss} style={styles.gloss} pointerEvents="none" />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', borderRadius: 999, borderWidth: 2, opacity: 0.5 },
  orb: {
    borderRadius: 999,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  gloss: { position: 'absolute', top: 0, left: '8%', right: '8%', height: '44%' },
});
