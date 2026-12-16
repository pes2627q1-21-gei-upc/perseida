import { X } from 'phosphor-react-native';
import type { ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ViewProps,
} from 'react-native';

import { useReducedMotion } from 'react-native-reanimated';

import { useIsWide } from '../../events/useIsWide';
import { radii, readingMaxWidth, type Theme, touch, useTheme } from '../../../shared/theme';
import { GlassPanel, QuietButton } from '../../../shared/ui';

export interface FeedModalShellProps {
  title: string;
  closeLabel: string;
  onClose: () => void;
  /**
   * TG-940 layout: on a narrow screen a bottom sheet with a grab handle and no button; on a
   * wide screen a centred card with the close button in its top-right corner.
   */
  adaptive?: boolean;
  /** Show the close button in the header (the default layout). */
  closeButton?: boolean;
  /** Extra props for the sheet itself (gestures, accessibility actions). */
  sheetProps?: ViewProps;
  children: ReactNode;
}

/**
 * Shared modal frame for feed sheets (TG-860): dimmed scrim, centred solid GlassPanel,
 * accessible header with title and close button. With `adaptive` it follows the Instagram
 * comments layout (TG-940).
 */
export function FeedModalShell({
  title,
  closeLabel,
  onClose,
  adaptive = false,
  closeButton = true,
  sheetProps,
  children,
}: FeedModalShellProps) {
  const theme = useTheme();
  const styles = createStyles(theme);
  const wide = useIsWide();
  const reducedMotion = useReducedMotion();
  const bottomSheet = adaptive && !wide;
  const showClose = adaptive ? wide : closeButton;

  const closeIcon = <X size={theme.iconSizes.md} color={theme.colors.text.primary} />;

  return (
    <Modal
      visible
      transparent
      animationType={adaptive && reducedMotion ? 'none' : bottomSheet ? 'slide' : 'fade'}
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        // Stryker disable next-line ConditionalExpression,EqualityOperator,StringLiteral: platform keyboard layout
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={[styles.backdrop, bottomSheet && styles.backdropBottom]}
      >
        {bottomSheet && (
          // Tapping the dimmed area outside the sheet closes it. It sits behind the sheet, so
          // taps on the sheet never reach it. Screen readers use the header's escape action.
          <Pressable
            testID="feed-sheet-backdrop"
            accessible={false}
            onPress={onClose}
            style={StyleSheet.absoluteFill}
          />
        )}
        <View
          testID="feed-sheet"
          accessibilityViewIsModal
          style={[styles.sheet, bottomSheet && styles.sheetBottom]}
          {...sheetProps}
        >
          <GlassPanel solid>
            <View style={styles.container}>
              {bottomSheet && <View testID="feed-sheet-handle" style={styles.handle} />}
              <View
                testID="feed-sheet-header"
                style={styles.header}
                // On a bottom sheet the header is the element that screen readers focus, so its
                // escape action is here: the close button is not shown on that layout.
                {...(bottomSheet
                  ? {
                      accessible: true,
                      accessibilityRole: 'header',
                      accessibilityLabel: title,
                      accessibilityActions: [{ name: 'escape', label: closeLabel }],
                      onAccessibilityAction: (event: { nativeEvent: { actionName: string } }) => {
                        if (event.nativeEvent.actionName === 'escape') onClose();
                      },
                    }
                  : {})}
              >
                {adaptive && wide && <View style={styles.headerSpacer} />}
                <Text
                  // On a bottom sheet the header View is the heading: a nested heading is invalid HTML
                  accessibilityRole={bottomSheet ? undefined : 'header'}
                  style={[styles.title, adaptive && styles.titleCentred]}
                >
                  {title}
                </Text>
                {showClose && <QuietButton label={closeLabel} icon={closeIcon} onPress={onClose} />}
              </View>
              {children}
            </View>
          </GlassPanel>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// Purely visual styles, all from theme tokens: left out of mutation testing on purpose.
// Stryker disable all
function createStyles({ colors, spacing, typography }: Theme) {
  return StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: colors.surface.scrim,
      justifyContent: 'center',
      alignItems: 'center',
      padding: spacing.md,
    },
    backdropBottom: {
      justifyContent: 'flex-end',
      padding: 0,
    },
    sheet: {
      width: '100%',
      maxWidth: readingMaxWidth,
      maxHeight: '90%',
    },
    sheetBottom: {
      maxWidth: undefined,
      maxHeight: '92%',
      borderTopLeftRadius: radii.lg,
      borderTopRightRadius: radii.lg,
      overflow: 'hidden',
    },
    handle: {
      alignSelf: 'center',
      width: 40,
      height: 4,
      borderRadius: radii.pill,
      backgroundColor: colors.text.secondary,
      opacity: 0.6,
    },
    container: {
      gap: spacing.md,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    headerSpacer: {
      width: touch.min,
    },
    title: {
      ...typography.title,
      color: colors.text.primary,
    },
    titleCentred: {
      flex: 1,
      textAlign: 'center',
    },
  });
}
// Stryker restore all
