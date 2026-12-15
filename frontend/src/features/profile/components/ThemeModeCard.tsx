import { Desktop, Moon, Sun } from 'phosphor-react-native';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';

import {
  setThemeMode,
  type Theme,
  type ThemeMode,
  useTheme,
  useThemeMode,
} from '../../../shared/theme';
import { GelSegmented, GlassPanel, type SegmentOption } from '../../../shared/ui';

/**
 * Theme of the app (TG-947), a card of the profile right below «Notificacions»: «Clar», «Fosc»
 * or «Sistema». The chosen option is told by the gel and by the checked state of the radio
 * button, never by colour alone. The choice stays on the device.
 */
export function ThemeModeCard() {
  const { t } = useTranslation();
  const theme = useTheme();
  const mode = useThemeMode();
  const styles = createStyles(theme);
  const iconSize = theme.iconSizes.md;

  const options: SegmentOption<ThemeMode>[] = [
    {
      value: 'light',
      label: t('profile.theme.light'),
      // Stryker disable next-line ArrowFunction: decorative icon, the label carries the meaning.
      icon: (c) => <Sun size={iconSize} color={c} />,
    },
    {
      value: 'dark',
      label: t('profile.theme.dark'),
      // Stryker disable next-line ArrowFunction: decorative icon, the label carries the meaning.
      icon: (c) => <Moon size={iconSize} color={c} />,
    },
    {
      value: 'system',
      label: t('profile.theme.system'),
      // Stryker disable next-line ArrowFunction: decorative icon, the label carries the meaning.
      icon: (c) => <Desktop size={iconSize} color={c} />,
    },
  ];

  return (
    <GlassPanel>
      <View style={styles.card}>
        <Text style={styles.title}>{t('profile.theme.title')}</Text>
        <GelSegmented
          kind="choice"
          wrap
          testID="theme-mode"
          accessibilityLabel={t('profile.theme.title')}
          options={options}
          value={mode}
          onChange={(next) => void setThemeMode(next)}
        />
      </View>
    </GlassPanel>
  );
}

// Purely visual styles from theme tokens, left out of mutation testing (convencions/testing.md).
// Stryker disable all
function createStyles({ colors, spacing, typography }: Theme) {
  return StyleSheet.create({
    card: { width: '100%', gap: spacing.sm },
    title: { ...typography.bodyStrong, color: colors.text.primary },
  });
}
// Stryker restore all
