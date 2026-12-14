import { Check, Globe } from 'phosphor-react-native';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AccessibilityInfo,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

import {
  DEFAULT_LANGUAGE,
  isLanguage,
  type Language,
  SUPPORTED_LANGUAGES,
} from '../../../shared/i18n';
import { moveFocusTo } from '../../../shared/a11y/moveFocusTo';
import { focusRingShadow, type Theme, useTheme } from '../../../shared/theme';
import { QuietButton } from '../../../shared/ui';
import { useChangeLanguage } from '../hooks/useChangeLanguage';

/**
 * Language dropdown of the profile card (TG-92): a globe and the code of the current language
 * (ES, CA, EN); pressed, it lists the three languages by their own name. It sits at the top
 * right of the card. The open list is drawn in a transparent modal under the button, so a touch
 * anywhere else on the screen closes it (TG-863).
 *
 * `placement="inline"` (the admin top bar, TG-95): the button takes its own room in the row and
 * only the status texts float, under the button and over the page.
 */
export function LanguageMenu({ placement = 'card' }: { placement?: 'card' | 'inline' }) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const styles = createStyles(theme);
  const inline = placement === 'inline';
  const [open, setOpen] = useState(false);
  const [buttonFocused, setButtonFocused] = useState(false);
  const [focusedOption, setFocusedOption] = useState<Language | null>(null);
  // What the live region says after a change (WCAG 4.1.3).
  const [changed, setChanged] = useState('');
  const { change, retry, isSaving, error } = useChangeLanguage();
  const ring = { boxShadow: focusRingShadow(theme.colors.focusRing) };
  const { width } = useWindowDimensions();
  const buttonRef = useRef<ComponentRef<typeof View>>(null);
  const [anchor, setAnchor] = useState<{ top: number; right: number } | null>(null);
  const close = () => setOpen(false);

  // A measure is only good for the width it was taken at (rotation, resized window). Adjusted
  // while rendering, not in an effect, so the misplaced list is never drawn.
  const [lastWidth, setLastWidth] = useState(width);
  if (width !== lastWidth) {
    setLastWidth(width);
    setOpen(false);
  }

  // Back to the button when the list closes, or the screen reader starts again from the top.
  // On the web the focus trap of the modal already does it.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !open && Platform.OS !== 'web' && buttonRef.current) {
      moveFocusTo(buttonRef.current);
    }
    wasOpen.current = open;
  }, [open]);

  const current: Language = isLanguage(i18n.language) ? i18n.language : DEFAULT_LANGUAGE;
  const code = current.toUpperCase();
  const hasError = Boolean(error);

  useEffect(() => {
    // Android reads the live region by itself; iOS ignores it and needs an explicit
    // announcement (WCAG 4.1.3). «Saving» needs none: the change is already announced.
    if (hasError && Platform.OS === 'ios') {
      AccessibilityInfo.announceForAccessibility(t('profile.languageMenu.error'));
    }
  }, [hasError, t]);

  // On the web (the admin panel) the open list closes with Escape, as the dialogs do (WCAG
  // 2.1.2); only while it is open, so the key is free for the rest of the page.
  useEffect(() => {
    if (!open || Platform.OS !== 'web') return;
    const onKey = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key === 'Escape') setOpen(false);
    };
    // The listener comes off the same page it went on, even if the page is gone by then.
    const page = document;
    page.addEventListener('keydown', onKey);
    return () => page.removeEventListener('keydown', onKey);
  }, [open]);

  const choose = (language: Language) => {
    setOpen(false);
    if (language === current) return;
    change(language);
    // The label of the button changes, but nothing tells the screen reader: announce it in
    // the new language. On the web announceForAccessibility does nothing: the live region
    // below says it there.
    const message = t('profile.languageMenu.changed', {
      lng: language,
      name: t(`profile.language.${language}`, { lng: language }),
    });
    AccessibilityInfo.announceForAccessibility(message);
    setChanged(message);
  };

  return (
    <View style={inline ? styles.rootInline : styles.root}>
      <Pressable
        ref={buttonRef}
        accessibilityRole="button"
        accessibilityLabel={t('profile.languageMenu.label', {
          code,
          name: t(`profile.language.${current}`),
        })}
        accessibilityHint={t('profile.languageMenu.hint')}
        accessibilityState={{ expanded: open }}
        onPress={() => {
          setOpen((wasOpen) => !wasOpen);
          // The message is about the last change: it goes once the list is used again.
          setChanged('');
          // Where the list goes: under the button, aligned with its right edge.
          // Stryker disable all: position on screen, visual only.
          buttonRef.current?.measureInWindow?.(
            (x: number, y: number, buttonWidth: number, height: number) =>
              setAnchor({ top: y + height + theme.spacing.xs, right: width - x - buttonWidth }),
          );
          // Stryker restore all
        }}
        onFocus={() => setButtonFocused(true)}
        onBlur={() => setButtonFocused(false)}
        style={[styles.button, buttonFocused && ring]}
      >
        <Globe size={theme.iconSizes.sm} color={theme.colors.text.primary} />
        <Text style={styles.code}>{code}</Text>
      </Pressable>

      {open && (
        <Modal
          testID="language-menu-modal"
          visible
          transparent
          // Stryker disable next-line BooleanLiteral: Android window flag, so the measure fits.
          statusBarTranslucent
          onRequestClose={close}
          // On the web the modal is a dialog, and a dialog has a name (WCAG 4.1.2).
          {...(Platform.OS === 'web' && { 'aria-label': t('profile.languageMenu.title') })}
        >
          <View
            accessibilityRole="radiogroup"
            accessibilityLabel={t('profile.languageMenu.title')}
            onAccessibilityEscape={close}
            style={[styles.list, styles.floatingList, anchor]}
          >
            {SUPPORTED_LANGUAGES.map((language) => {
              const selected = language === current;
              return (
                <Pressable
                  key={language}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  onPress={() => choose(language)}
                  onFocus={() => setFocusedOption(language)}
                  onBlur={() => setFocusedOption(null)}
                  style={[styles.option, focusedOption === language && ring]}
                >
                  <Text style={selected ? styles.optionSelected : styles.optionText}>
                    {t(`profile.language.${language}`)}
                  </Text>
                  {selected && (
                    <Check
                      size={theme.iconSizes.sm}
                      color={theme.colors.brand}
                      // Stryker disable next-line StringLiteral: icon weight, visual only.
                      weight="bold"
                    />
                  )}
                </Pressable>
              );
            })}
          </View>
          {/* Only for the pointer: the keyboard has Escape, Android its back button and
              VoiceOver its escape gesture. After the list, so the focus trap of the web does not
              start here. */}
          <Pressable
            testID="language-menu-backdrop"
            accessible={false}
            focusable={false}
            tabIndex={-1}
            onPress={close}
            style={StyleSheet.absoluteFill}
          />
        </Modal>
      )}

      {(isSaving || error) && (
        <View style={[styles.statuses, inline && styles.floatingStatuses]} pointerEvents="box-none">
          {isSaving && (
            <Text accessibilityLiveRegion="polite" style={styles.status}>
              {t('profile.languageMenu.saving')}
            </Text>
          )}

          {error && (
            <View style={styles.errorBox}>
              <Text
                accessibilityRole="alert"
                accessibilityLiveRegion="polite"
                style={styles.status}
              >
                {t('profile.languageMenu.error')}
              </Text>
              <QuietButton label={t('profile.retry')} onPress={retry} />
            </View>
          )}
        </View>
      )}

      {/* Only on the web, where announceForAccessibility does nothing: a live region for the
          screen reader alone, always there so it is listening before the text arrives. */}
      {Platform.OS === 'web' && (
        <View accessibilityLiveRegion="polite" pointerEvents="none" style={styles.srOnly}>
          <Text>{changed}</Text>
        </View>
      )}
    </View>
  );
}

// Purely visual styles, all from theme tokens. They are left out of mutation testing on
// purpose (convencions/testing.md, «Mutation testing»); behaviour stays in the JSX above.
// Stryker disable all
function createStyles({ colors, radii, spacing, typography, touch }: Theme) {
  // No theme token for the border width yet: 1 is what the glass cards use everywhere.
  const solidGlass = {
    borderWidth: 1,
    borderColor: colors.surface.glassBorder,
    backgroundColor: colors.surface.glassSolid,
  };

  return StyleSheet.create({
    root: {
      position: 'absolute',
      top: 0,
      right: 0,
      zIndex: 1,
      maxWidth: spacing.xxl * 5,
      alignItems: 'flex-end',
      gap: spacing.xs,
    },
    // In the flow of the row; it is the frame the status texts hang from. Over its siblings:
    // at 360 px the sign-out button wraps under it and would cover them.
    rootInline: { alignItems: 'flex-end', zIndex: 1 },
    // Over the whole screen; top and right are replaced by the place of the button once measured.
    // Over the backdrop, which comes after it.
    floatingList: {
      position: 'absolute',
      top: touch.min + spacing.xs,
      right: spacing.md,
      zIndex: 1,
    },
    floatingStatuses: {
      position: 'absolute',
      top: touch.min + spacing.xs,
      right: 0,
      zIndex: 1,
      width: spacing.xxl * 5,
    },
    statuses: { alignItems: 'flex-end', gap: spacing.xs },
    // Visually hidden (sr-only): read, never seen, never in the way of a tap.
    srOnly: { position: 'absolute', width: 1, height: 1, overflow: 'hidden' },
    button: {
      ...solidGlass,
      minHeight: touch.min,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      paddingHorizontal: spacing.md,
      borderRadius: radii.pill,
    },
    code: { ...typography.bodyStrong, color: colors.text.primary },
    list: { ...solidGlass, borderRadius: radii.lg, overflow: 'hidden', minWidth: spacing.xxl * 3 },
    option: {
      minHeight: touch.min,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
      paddingHorizontal: spacing.md,
    },
    optionText: { ...typography.body, color: colors.text.primary },
    optionSelected: { ...typography.bodyStrong, color: colors.brand },
    status: {
      ...solidGlass,
      ...typography.caption,
      color: colors.text.primary,
      padding: spacing.sm,
      borderRadius: radii.md,
      overflow: 'hidden',
    },
    errorBox: { alignItems: 'flex-end', gap: spacing.xs },
  });
}
// Stryker restore all
