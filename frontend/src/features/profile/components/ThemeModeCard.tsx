import { Check, CaretDown, CaretUp } from 'phosphor-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  buildTheme,
  focusRingShadow,
  setThemeMode,
  type Theme,
  type ThemeMode,
  type ThemeName,
  touch,
  useTheme,
  useThemeMode,
} from '../../../shared/theme';
import { GlassPanel } from '../../../shared/ui';

const SWATCH_SIZE = 26;

/** The five modes in the order of the list, each with the theme(s) its swatch shows. */
const OPTIONS: readonly { mode: ThemeMode; top: ThemeName; low: ThemeName }[] = [
  { mode: 'system', top: 'dia', low: 'nit' },
  { mode: 'light', top: 'dia', low: 'dia' },
  { mode: 'posta', top: 'posta', low: 'posta' },
  { mode: 'dark', top: 'nit', low: 'nit' },
  { mode: 'vermell', top: 'vermell', low: 'vermell' },
];

/** A round sample of the sky of a mode: two halves from the sky tokens. Purely decorative. */
function Swatch({ top, low, border }: { top: ThemeName; low: ThemeName; border: string }) {
  const sky = {
    top: buildTheme(top).colors.sky.top,
    low: buildTheme(low).colors.sky.low,
  };
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.swatch, { borderColor: border }]}
    >
      <View style={{ flex: 1, backgroundColor: sky.top }} />
      <View style={{ flex: 1, backgroundColor: sky.low }} />
    </View>
  );
}

/**
 * Theme of the app (TG-947, TG-967), a card of the profile below «Notificacions»: a dropdown
 * (accordion) with the current theme that opens a list of five radio options: «Sistema»,
 * «Clar», «Posta», «Fosc» and «Vermell». The chosen one is told by a check and the checked
 * state, never by colour alone. The choice stays on the device.
 */
export function ThemeModeCard() {
  const { t } = useTranslation();
  const theme = useTheme();
  const mode = useThemeMode();
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  const [focusedMode, setFocusedMode] = useState<ThemeMode | null>(null);
  const rowStyles = createStyles(theme);
  const title = t('profile.theme.title');
  const current = OPTIONS.find((option) => option.mode === mode) ?? OPTIONS[0];
  const Caret = open ? CaretUp : CaretDown;

  return (
    <GlassPanel>
      <View style={rowStyles.card}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={title}
          // The visible value is not read with a label, so it goes here: «Tema, Sistema».
          accessibilityValue={{ text: t(`profile.theme.${current.mode}`) }}
          accessibilityState={{ expanded: open }}
          onPress={() => setOpen((value) => !value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={({ pressed }) => [
            rowStyles.row,
            pressed && rowStyles.pressed,
            focused && { boxShadow: focusRingShadow(theme.colors.focusRing) },
          ]}
        >
          <Swatch top={current.top} low={current.low} border={theme.colors.surface.glassBorder} />
          <Text style={[rowStyles.title, rowStyles.grow]}>{title}</Text>
          <Text style={rowStyles.value}>{t(`profile.theme.${current.mode}`)}</Text>
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Caret size={theme.iconSizes.md} color={theme.colors.text.secondary} />
          </View>
        </Pressable>

        {open && (
          <View accessibilityRole="radiogroup" accessibilityLabel={title} style={rowStyles.list}>
            {OPTIONS.map((option) => {
              const selected = option.mode === mode;
              const label = t(`profile.theme.${option.mode}`);
              return (
                <Pressable
                  key={option.mode}
                  accessibilityRole="radio"
                  accessibilityLabel={label}
                  accessibilityState={{ checked: selected }}
                  onPress={() => {
                    void setThemeMode(option.mode);
                    setOpen(false);
                  }}
                  onFocus={() => setFocusedMode(option.mode)}
                  onBlur={() => setFocusedMode(null)}
                  style={({ pressed }) => [
                    rowStyles.row,
                    pressed && rowStyles.pressed,
                    focusedMode === option.mode && {
                      boxShadow: focusRingShadow(theme.colors.focusRing),
                    },
                  ]}
                >
                  <Swatch
                    top={option.top}
                    low={option.low}
                    border={theme.colors.surface.glassBorder}
                  />
                  <Text
                    style={[rowStyles.option, rowStyles.grow, selected && rowStyles.optionSelected]}
                  >
                    {label}
                  </Text>
                  {selected && (
                    <View
                      accessibilityElementsHidden
                      importantForAccessibility="no-hide-descendants"
                    >
                      <Check size={theme.iconSizes.md} color={theme.colors.brand} weight="bold" />
                    </View>
                  )}
                </Pressable>
              );
            })}
          </View>
        )}
      </View>
    </GlassPanel>
  );
}

// Purely visual styles from theme tokens, left out of mutation testing (convencions/testing.md).
// Stryker disable all
const styles = StyleSheet.create({
  swatch: {
    width: SWATCH_SIZE,
    height: SWATCH_SIZE,
    borderRadius: SWATCH_SIZE / 2,
    borderWidth: 1,
    overflow: 'hidden',
  },
});

function createStyles({ colors, radii, spacing, typography }: Theme) {
  return StyleSheet.create({
    card: { width: '100%' },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      minHeight: touch.min,
      borderRadius: radii.sm,
    },
    pressed: { backgroundColor: colors.surface.onGlass },
    grow: { flex: 1 },
    title: { ...typography.bodyStrong, color: colors.text.primary },
    value: { ...typography.body, color: colors.text.secondary },
    list: {
      marginTop: spacing.xs,
      paddingTop: spacing.xs,
      borderTopWidth: 1,
      borderTopColor: colors.surface.glassBorder,
    },
    option: { ...typography.body, color: colors.text.primary },
    optionSelected: { ...typography.bodyStrong, color: colors.brand },
  });
}
// Stryker restore all
