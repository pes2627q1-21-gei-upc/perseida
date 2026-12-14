import { PlayCircle, Sparkle } from 'phosphor-react-native';
import { useTranslation } from 'react-i18next';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';

import { safeHttpsUrl } from '../../../shared/security/safeUrl';
import { fontFamilies, type Theme, useTheme } from '../../../shared/theme';
import type { Apod } from '../../apod/api/getApodToday';
import { formatApodDate } from '../../apod/formatApodDate';

export interface ApodFeedCardProps {
  apod: Apod;
  onOpen: () => void;
  testID?: string;
}

// Stryker disable next-line ArithmeticOperator: aspect ratio is purely visual
const PREVIEW_RATIO = 16 / 9;

/**
 * Highlighted «Picture of the day» card pinned at the top of the general feed (TG-860).
 * Flat glass surface with a subtle brand border so it stands out without adding a BlurView per item.
 */
export function ApodFeedCard({ apod, onOpen, testID }: ApodFeedCardProps) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const styles = createStyles(theme);
  const formattedDate = formatApodDate(apod.date, i18n.language);
  const mediaUrl = safeHttpsUrl(apod.url);

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityHint={t('feed.apod.openHint')}
      onPress={onOpen}
      // Stryker disable next-line all: purely visual pressed style
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
    >
      <View style={styles.header}>
        <View style={styles.badge}>
          <Sparkle size={theme.iconSizes.sm} weight="fill" color={theme.colors.brand} aria-hidden />
          <Text style={styles.badgeText}>{t('feed.apod.title')}</Text>
        </View>
        <Text style={styles.date}>{formattedDate}</Text>
      </View>

      {apod.media_type === 'image' && mediaUrl ? (
        <Image
          accessible
          accessibilityRole="image"
          source={{ uri: mediaUrl }}
          accessibilityLabel={apod.title}
          resizeMode="cover"
          style={styles.media}
        />
      ) : (
        // Stryker disable next-line ArrayDeclaration: purely visual style
        <View style={[styles.media, styles.videoPlaceholder]}>
          <PlayCircle
            size={theme.iconSizes.lg}
            weight="duotone"
            color={theme.colors.brand}
            aria-hidden
          />
          <Text style={styles.videoLabel}>{t('apod.videoLabel')}</Text>
        </View>
      )}

      <Text style={styles.title}>{apod.title}</Text>
    </Pressable>
  );
}

// Purely visual styles, all from theme tokens: left out of mutation testing on purpose.
// Stryker disable all
function createStyles({ colors, radii, spacing, touch, typography }: Theme) {
  return StyleSheet.create({
    card: {
      minHeight: touch.min,
      backgroundColor: colors.surface.glass,
      borderColor: colors.brand,
      borderWidth: 1.5,
      borderRadius: radii.lg,
      padding: spacing.md,
      gap: spacing.sm,
    },
    pressed: {
      backgroundColor: colors.surface.onGlass,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      flexWrap: 'wrap',
      gap: spacing.sm,
    },
    badge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    badgeText: {
      ...typography.caption,
      fontFamily: fontFamilies.sansSemiBold,
      color: colors.brand,
    },
    date: {
      ...typography.caption,
      color: colors.text.secondary,
    },
    media: {
      width: '100%',
      aspectRatio: PREVIEW_RATIO,
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: colors.surface.glassBorder,
      backgroundColor: colors.surface.onGlass,
      overflow: 'hidden',
    },
    videoPlaceholder: {
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.xs,
      padding: spacing.md,
    },
    videoLabel: {
      ...typography.caption,
      color: colors.text.secondary,
    },
    title: {
      ...typography.title,
      color: colors.text.primary,
    },
  });
}
// Stryker restore all
