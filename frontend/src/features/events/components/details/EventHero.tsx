import { Calendar, CircleIcon, MapPin } from 'phosphor-react-native';
import type { ComponentRef, Ref } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { type Theme, useTheme } from '../../../../shared/theme';
import { GlassPanel } from '../../../../shared/ui';
import type { EventCategory } from '../../api/getEvents';
import { EventOrb } from '../EventOrb';
import { MARKER_SIZE } from '../markerIcon';

interface Props {
  category: EventCategory;
  title: string;
  /** Name of the category, in the language of the app. */
  categoryLabel: string;
  /** "Active now" in the language of the app, or `null` when the event is not happening. */
  activeLabel: string | null;
  /** `null` when the event is not among the ones of the app's lists: there is no time to tell. */
  whenText: string | null;
  whereText: string | null;
  /** The heading of the page: the page puts the focus there when it opens (web). */
  titleRef?: Ref<ComponentRef<typeof Text>>;
}

/** The orb of the hero is twice the marker of the map: the biggest light of the screen. */
const HERO_ORB = MARKER_SIZE * 2;

/**
 * The head of the page of an event: a big glass orb with its glow, the title as the heading of
 * the page, the category (and whether it is happening now) and when and where. It is the one
 * glass panel with blur of the page besides the top bar.
 */
export function EventHero({
  category,
  title,
  categoryLabel,
  activeLabel,
  whenText,
  whereText,
  titleRef,
}: Props) {
  const theme = useTheme();
  const styles = createStyles(theme);
  const { colors, iconSizes } = theme;

  return (
    <GlassPanel>
      <View style={styles.hero}>
        <EventOrb category={category} active={activeLabel !== null} size={HERO_ORB} />
        <Text ref={titleRef} accessibilityRole="header" style={styles.title}>
          {title}
        </Text>
        <View style={styles.chips}>
          <View style={styles.chip}>
            <Text style={styles.chipText}>{categoryLabel}</Text>
          </View>
          {activeLabel !== null && (
            <View style={styles.chip}>
              <CircleIcon size={iconSizes.sm / 2} weight="fill" color={colors.accentGlow} />
              <Text style={styles.chipText}>{activeLabel}</Text>
            </View>
          )}
        </View>
        {(whenText !== null || whereText !== null) && (
          <View testID="hero-meta" style={styles.metaBlock}>
            <View style={styles.divider} />
            <View style={styles.meta}>
              {whenText !== null && (
                <View style={styles.row}>
                  <Calendar size={iconSizes.sm} color={colors.text.secondary} />
                  <Text style={styles.rowText}>{whenText}</Text>
                </View>
              )}
              {whereText !== null && (
                <View style={styles.row}>
                  <MapPin size={iconSizes.sm} color={colors.text.secondary} />
                  <Text style={styles.rowText}>{whereText}</Text>
                </View>
              )}
            </View>
          </View>
        )}
      </View>
    </GlassPanel>
  );
}

// Purely visual styles from theme tokens, left out of mutation testing (convencions/testing.md).
// Stryker disable all
function createStyles({ colors, radii, spacing, typography }: Theme) {
  return StyleSheet.create({
    hero: { alignItems: 'center', gap: spacing.md, padding: spacing.sm },
    title: { ...typography.headline, textAlign: 'center', color: colors.text.primary },
    chips: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'center',
      gap: spacing.sm,
    },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.xs,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: colors.surface.glassBorder,
      backgroundColor: colors.surface.onGlass,
    },
    chipText: { ...typography.bodyStrong, color: colors.text.primary },
    metaBlock: { alignSelf: 'stretch', gap: spacing.md },
    divider: {
      alignSelf: 'stretch',
      height: 1,
      backgroundColor: colors.surface.glassBorder,
    },
    meta: { alignItems: 'center', gap: spacing.sm },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    rowText: { ...typography.body, flexShrink: 1, textAlign: 'center', color: colors.text.primary },
  });
}
// Stryker restore all
