import { X } from 'phosphor-react-native';
import type { ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  StyleSheet,
  Text,
  View,
  type ViewProps,
} from 'react-native';

import { readingMaxWidth, type Theme, useTheme } from '../../../shared/theme';
import { GlassPanel, QuietButton } from '../../../shared/ui';

export interface FeedModalShellProps {
  title: string;
  closeLabel: string;
  onClose: () => void;
  /** Show the close button in the header (TG-940: the comments are closed by gesture). */
  closeButton?: boolean;
  /** Extra props for the sheet itself (gestures, accessibility actions). */
  sheetProps?: ViewProps;
  children: ReactNode;
}

/**
 * Shared modal frame for feed sheets (TG-860): dimmed scrim, centered solid GlassPanel,
 * accessible header with title and close button.
 */
export function FeedModalShell({
  title,
  closeLabel,
  onClose,
  closeButton = true,
  sheetProps,
  children,
}: FeedModalShellProps) {
  const theme = useTheme();
  const styles = createStyles(theme);

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        // Stryker disable next-line ConditionalExpression,EqualityOperator,StringLiteral: platform keyboard layout
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.backdrop}
      >
        <View accessibilityViewIsModal style={styles.sheet} {...sheetProps}>
          <GlassPanel solid>
            <View style={styles.container}>
              <View style={styles.header}>
                <Text accessibilityRole="header" style={styles.title}>
                  {title}
                </Text>
                {closeButton && (
                  <QuietButton
                    label={closeLabel}
                    icon={<X size={theme.iconSizes.sm} color={theme.colors.text.primary} />}
                    onPress={onClose}
                  />
                )}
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
    sheet: {
      width: '100%',
      maxWidth: readingMaxWidth,
      maxHeight: '90%',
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
    title: {
      ...typography.title,
      color: colors.text.primary,
    },
  });
}
// Stryker restore all
