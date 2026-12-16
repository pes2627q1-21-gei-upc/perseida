import type { ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

import { readingMaxWidth, useTheme } from '../theme';
import { GelButton } from './GelButton';
import { GlassPanel } from './GlassPanel';
import { QuietButton } from './QuietButton';

interface Props {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  /** Also what the back button of the system and Escape on the web do. */
  onCancel: () => void;
  /** The action is in progress: the confirm button is announced as busy and ignores taps. */
  busy?: boolean;
  /** What the dialog still needs from the person (e.g. a choice): the confirm button is disabled. */
  confirmDisabled?: boolean;
  /** A form or a list, between the message and the buttons. */
  children?: ReactNode;
}

/** Share of the window height the content may take; the buttons always stay below it. */
const CONTENT_MAX_HEIGHT_RATIO = 0.5;

/**
 * Asks before something that cannot be undone. A glass panel over a veil, in a Modal so it
 * works on every platform (`Alert.alert` does nothing on the web): the system sends the focus
 * into it, and screen readers leave the screen behind alone.
 */
export function ConfirmDialog({
  visible,
  title,
  message,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
  busy = false,
  confirmDisabled = false,
  children,
}: Props) {
  const { colors, spacing, typography } = useTheme();
  const { height } = useWindowDimensions();

  return (
    <Modal
      testID="confirm-dialog-modal"
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onCancel}
    >
      {/* A field inside (e.g. the details of a report) must not end up under the keyboard
          (WCAG 2.4.11). On Android the window of the Modal already resizes. */}
      <KeyboardAvoidingView
        testID="confirm-dialog-keyboard"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.keyboard}
      >
        <View
          testID="confirm-dialog"
          accessibilityViewIsModal
          style={[styles.veil, { backgroundColor: colors.surface.scrim, padding: spacing.md }]}
        >
          <View style={[styles.panel, { maxWidth: readingMaxWidth }]}>
            <GlassPanel>
              <View style={{ gap: spacing.md }}>
                <Text
                  accessibilityRole="header"
                  style={[typography.title, { color: colors.text.primary }]}
                >
                  {title}
                </Text>
                <Text style={[typography.body, { color: colors.text.primary }]}>{message}</Text>
                {children && (
                  <ScrollView
                    testID="confirm-dialog-content"
                    style={{ maxHeight: height * CONTENT_MAX_HEIGHT_RATIO }}
                    keyboardShouldPersistTaps="handled"
                  >
                    {children}
                  </ScrollView>
                )}
                <View style={[styles.actions, { gap: spacing.sm }]}>
                  <QuietButton label={cancelLabel} onPress={onCancel} />
                  <GelButton
                    label={confirmLabel}
                    onPress={onConfirm}
                    busy={busy}
                    disabled={confirmDisabled}
                  />
                </View>
              </View>
            </GlassPanel>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  keyboard: { flex: 1 },
  veil: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  panel: { width: '100%' },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap' },
});
