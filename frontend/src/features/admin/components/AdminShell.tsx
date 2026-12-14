import { usePathname, useRouter } from 'expo-router';
import { ArrowLeft } from 'phosphor-react-native';
import { type ComponentRef, type ReactNode, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { type EdgeInsets, useSafeAreaInsets } from 'react-native-safe-area-context';

import { moveFocusTo } from '../../../shared/a11y/moveFocusTo';
import { focusRingShadow, type Theme, useTheme } from '../../../shared/theme';
import { GlassPanel, QuietButton, SkyBackground } from '../../../shared/ui';
import { LogoutButton } from '../../auth/components/LogoutButton';
import { LanguageMenu } from '../../language';

/**
 * Frame of every page of the admin panel (TG-77 criteri 6): the sky scene, a glass top bar with
 * the name of the app, and the page under it. The home also has the language menu and, at the
 * bottom right, the sign-out button; the sections have a way back to the home instead (TG-905).
 * Made for a laptop: the content keeps to the desktop width and scrolls when the window is short.
 * For the keyboard and the screen reader (criteri 8): a link to skip the bar, and the bar and the
 * page as regions.
 */
export function AdminShell({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  // Every section hangs from the home: only there is there nowhere to go back to (TG-905).
  const isHome = usePathname() === '/panel';
  const main = useRef<ComponentRef<typeof View>>(null);
  const [skipFocused, setSkipFocused] = useState(false);
  const styles = shellStyles(theme, insets, isHome);

  return (
    <SkyBackground>
      <View testID="admin-shell" style={styles.root}>
        {/* First thing the keyboard reaches; invisible until it has the focus (WCAG 2.4.1). */}
        <View
          testID="skip-link-ring"
          // Hidden, the pointer goes through it to the bar; the keyboard still reaches it.
          pointerEvents={skipFocused ? 'auto' : 'none'}
          style={[
            styles.skipRing,
            {
              opacity: skipFocused ? 1 : 0,
              ...(skipFocused && { boxShadow: focusRingShadow(theme.colors.focusRing) }),
            },
          ]}
        >
          <Pressable
            accessibilityRole="link"
            onFocus={() => setSkipFocused(true)}
            onBlur={() => setSkipFocused(false)}
            onPress={() => {
              // Stryker disable next-line ConditionalExpression: the ref is set once mounted; the guard is for the type.
              if (main.current) moveFocusTo(main.current);
            }}
            style={styles.skipLink}
          >
            <Text style={styles.skipText}>{t('admin.skipToContent')}</Text>
          </Pressable>
        </View>
        <View
          role="banner"
          accessibilityLabel={t('admin.topBar.label')}
          style={[styles.column, styles.banner]}
        >
          {/* Not clipped: the status texts of the language menu hang below the bar. */}
          <GlassPanel clip={false}>
            <View style={styles.bar}>
              {!isHome && (
                <QuietButton
                  iconOnly
                  label={t('admin.topBar.backHome')}
                  onPress={() => router.push('/panel')}
                  icon={
                    <View
                      accessibilityElementsHidden
                      importantForAccessibility="no-hide-descendants"
                    >
                      <ArrowLeft size={theme.iconSizes.md} color={theme.colors.text.primary} />
                    </View>
                  }
                />
              )}
              {/* The name of the app is not translated (US #93). */}
              <Text style={styles.appName}>Perseida</Text>
              {isHome && <LanguageMenu placement="inline" />}
            </View>
          </GlassPanel>
        </View>
        <ScrollView contentContainerStyle={styles.scroll}>
          <View
            ref={main}
            role="main"
            accessibilityLabel={t('admin.main.label')}
            tabIndex={-1}
            style={styles.column}
          >
            {children}
          </View>
        </ScrollView>
        {isHome && (
          <View testID="logout-corner" style={styles.logoutCorner}>
            <LogoutButton iconOnly />
          </View>
        )}
      </View>
    </SkyBackground>
  );
}

// Purely visual styles, all from theme tokens. They are left out of mutation testing on purpose:
// a changed padding, radius or font is not behaviour a unit test should pin down
// (convencions/testing.md, «Mutation testing»). Behaviour stays in the JSX above.
// Stryker disable all
function shellStyles(theme: Theme, insets: EdgeInsets, isHome: boolean) {
  const { spacing, colors, typography } = theme;
  return {
    root: {
      flex: 1,
      paddingTop: insets.top + spacing.sm,
      paddingLeft: insets.left + spacing.md,
      paddingRight: insets.right + spacing.md,
    },
    column: {
      width: '100%',
      maxWidth: theme.breakpoints.desktop,
      alignSelf: 'center',
    },
    skipRing: {
      position: 'absolute',
      zIndex: 10,
      top: insets.top + spacing.sm,
      left: insets.left + spacing.md,
      borderRadius: theme.radii.pill,
      backgroundColor: colors.surface.glassSolid,
    },
    skipLink: {
      minHeight: theme.touch.min,
      justifyContent: 'center',
      paddingHorizontal: spacing.md,
    },
    skipText: { ...typography.bodyStrong, color: colors.text.primary },
    // Over the page below, so the status texts of the language menu are drawn on top of it.
    banner: { zIndex: 1 },
    bar: {
      flexDirection: 'row',
      // On a narrow phone the buttons go to a second line instead of out of the bar.
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
    },
    appName: { ...typography.title, color: colors.text.primary, flexGrow: 1 },
    // On the home, room under the content so the floating button never covers it.
    scroll: {
      paddingTop: spacing.lg,
      paddingBottom: insets.bottom + spacing.lg + (isHome ? theme.touch.min + spacing.md : 0),
    },
    // Solid behind the button: it floats over whatever scrolls under it.
    logoutCorner: {
      position: 'absolute',
      right: insets.right + spacing.md,
      bottom: insets.bottom + spacing.md,
      borderRadius: theme.radii.pill,
      backgroundColor: colors.surface.glassSolid,
    },
  } as const;
}
// Stryker restore all
