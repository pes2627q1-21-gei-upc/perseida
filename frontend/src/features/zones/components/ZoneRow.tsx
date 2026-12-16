import { Cloud, MapPin, Star } from 'phosphor-react-native';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';

import { type Theme, useTheme } from '../../../shared/theme';
import { formatDistance } from '../../meeting-points/formatMeetingPoint';
import type { RecommendedZone } from '../api/recommendedZones';

interface Props {
  zone: RecommendedZone;
  /** False leaves the score out (TG-969): it weighs the sky, not whether the event is seen. */
  showScore?: boolean;
}

/**
 * One recommended zone (TG-72): its name, distance, score, clouds and light pollution, all as
 * text (the light pollution as a word, not only a colour). Read as a single item that says all
 * of it; it only informs, so it is not pressable. It goes on glass.
 */
export function ZoneRow({ zone, showScore = true }: Props) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const { colors, iconSizes } = theme;
  const styles = createStyles(theme);
  const distance = formatDistance(zone.distance_km * 1000, i18n.language);
  const score = t('zones.row.score', { score: zone.recommendation_score });
  const clouds = t('zones.row.cloudCoverage', { percent: zone.cloud_coverage });
  const pollutionTitle = t('zones.row.lightPollution');
  const pollution = t(`zones.lightPollution.${zone.light_pollution}`);
  const label = [zone.name, distance, showScore && score, clouds, `${pollutionTitle}: ${pollution}`]
    .filter(Boolean)
    .join(', ');

  return (
    <View accessible accessibilityLabel={label} style={styles.row}>
      {/* Decorative: everything reaches screen readers through the label. */}
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <MapPin size={iconSizes.md} color={colors.text.primary} />
      </View>
      <View style={styles.text}>
        <Text style={styles.name}>{zone.name}</Text>
        <Text style={styles.detail}>{distance}</Text>
        <View style={styles.line}>
          {showScore && (
            <View style={styles.item}>
              <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                <Star size={iconSizes.sm} color={colors.text.secondary} />
              </View>
              <Text style={styles.detail}>{score}</Text>
            </View>
          )}
          <View style={styles.item}>
            <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <Cloud size={iconSizes.sm} color={colors.text.secondary} />
            </View>
            <Text style={styles.detail}>{clouds}</Text>
          </View>
        </View>
        <View style={styles.line}>
          <Text style={styles.detail}>{pollutionTitle}</Text>
          <View style={styles.chip}>
            <Text style={styles.chipText}>{pollution}</Text>
          </View>
        </View>
      </View>
    </View>
  );
}

// Purely visual styles, all from theme tokens. They are left out of mutation testing on
// purpose: a changed padding or colour is not behaviour a unit test should pin down
// (convencions/testing.md, «Mutation testing»). Behaviour stays in the JSX above.
// Stryker disable all
function createStyles({ colors, radii, spacing, typography }: Theme) {
  return StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
    text: { flex: 1, gap: spacing.xs },
    line: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
    item: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    name: { ...typography.bodyStrong, color: colors.text.primary },
    detail: { ...typography.caption, color: colors.text.secondary },
    chip: {
      borderWidth: 1,
      borderRadius: radii.pill,
      borderColor: colors.surface.glassBorder,
      backgroundColor: colors.surface.onGlass,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
    },
    chipText: { ...typography.caption, color: colors.text.primary },
  });
}
// Stryker restore all
