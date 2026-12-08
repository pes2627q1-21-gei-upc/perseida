import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, Platform, StyleSheet, Text, TextInput, View } from 'react-native';

import { focusRingShadow, readingMaxWidth, useTheme } from '../../../../shared/theme';
import { GelButton, GlassPanel, QuietButton } from '../../../../shared/ui';

/** The longest reason the API accepts. */
export const MAX_REASON_LENGTH = 500;

/** What can be wrong with the reason: found here, or answered by the server with a 422. */
export type ReasonError = 'required' | 'tooLong' | 'invalid';

interface Props {
  /** Name of the account, for the messages. */
  name: string;
  /** The text to start with, when the dialog opens again after the server refused the reason. */
  initialReason?: string;
  /** The error to show on the field from the start (the server's 422). */
  initialError?: ReasonError | null;
  /** The person confirmed: `reason` comes trimmed of blanks. */
  onConfirm: (reason: string) => void;
  /** Cancel, the back button of the system or Escape on the web. */
  onCancel: () => void;
}

/**
 * Suspension in two steps: the reason (required, up to 500 characters, error on the field) and
 * a confirmation. A Modal, so it works on every platform; screen readers leave the screen behind
 * alone. Mount it to open it and unmount it to close it: it starts at the first step every time,
 * empty unless the server refused the reason (then with that text and the error on the field). The reason is kept when going back from the confirmation.
 */
export function SuspendDialog({
  name,
  initialReason = '',
  initialError = null,
  onConfirm,
  onCancel,
}: Props) {
  const { t } = useTranslation();
  const { colors, spacing, typography, radii, touch } = useTheme();
  const [step, setStep] = useState<'reason' | 'confirm'>('reason');
  const [reason, setReason] = useState(initialReason);
  const [fieldError, setFieldError] = useState<ReasonError | null>(initialError);
  const [focused, setFocused] = useState(false);
  const trimmed = reason.trim();

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const trapFocus = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCancel();
        return;
      }
      if (event.key !== 'Tab') return;
      const dialog = document.querySelector('[data-testid="suspend-dialog"]');
      if (!dialog) return;
      const controls = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [role="button"]:not([aria-disabled="true"]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.tabIndex >= 0);
      if (!controls.length) return;
      const current = controls.indexOf(document.activeElement as HTMLElement);
      if (
        current === -1 ||
        (event.shiftKey && current === 0) ||
        (!event.shiftKey && current === controls.length - 1)
      ) {
        event.preventDefault();
        (event.shiftKey ? controls[controls.length - 1] : controls[0]).focus();
      }
    };
    window.addEventListener('keydown', trapFocus, true);
    return () => window.removeEventListener('keydown', trapFocus, true);
  }, [onCancel]);

  const goOn = () => {
    if (trimmed === '') return setFieldError('required');
    if (reason.length > MAX_REASON_LENGTH) return setFieldError('tooLong');
    setFieldError(null);
    setStep('confirm');
  };

  return (
    <Modal
      testID="suspend-dialog-modal"
      visible
      transparent
      animationType="fade"
      onRequestClose={onCancel}
    >
      <View
        testID="suspend-dialog"
        accessibilityViewIsModal
        style={[styles.veil, { backgroundColor: colors.surface.scrim, padding: spacing.md }]}
      >
        <View style={[styles.panel, { maxWidth: readingMaxWidth }]}>
          <GlassPanel>
            <View style={{ gap: spacing.md }}>
              {step === 'reason' ? (
                <>
                  <Text
                    accessibilityRole="header"
                    style={[typography.title, { color: colors.text.primary }]}
                  >
                    {t('admin.users.suspendDialog.title')}
                  </Text>
                  <Text style={[typography.body, { color: colors.text.primary }]}>
                    {t('admin.users.suspendDialog.message', { name })}
                  </Text>
                  <View style={{ gap: spacing.xs }}>
                    <Text style={[typography.bodyStrong, { color: colors.text.primary }]}>
                      {t('admin.users.suspendDialog.reasonLabel')}
                    </Text>
                    <TextInput
                      accessibilityLabel={t('admin.users.suspendDialog.reasonLabel')}
                      placeholder={t('admin.users.suspendDialog.reasonPlaceholder')}
                      placeholderTextColor={colors.text.secondary}
                      value={reason}
                      onChangeText={(text) => {
                        setReason(text);
                        setFieldError(null);
                      }}
                      onSubmitEditing={goOn}
                      onFocus={() => setFocused(true)}
                      onBlur={() => setFocused(false)}
                      multiline
                      submitBehavior="submit"
                      returnKeyType="next"
                      autoFocus
                      style={[
                        {
                          minHeight: touch.min,
                          paddingHorizontal: spacing.md,
                          paddingVertical: spacing.sm,
                          borderRadius: radii.lg,
                          borderWidth: 1,
                          borderColor: fieldError
                            ? colors.state.danger
                            : colors.surface.glassBorder,
                          backgroundColor: colors.surface.glassSolid,
                          color: colors.text.primary,
                          ...typography.body,
                        },
                        focused && { boxShadow: focusRingShadow(colors.focusRing) },
                      ]}
                    />
                    <Text style={[typography.caption, { color: colors.text.secondary }]}>
                      {t('admin.users.suspendDialog.counter', {
                        count: reason.length,
                        max: MAX_REASON_LENGTH,
                      })}
                    </Text>
                    {fieldError ? (
                      <Text
                        accessibilityRole="alert"
                        accessibilityLiveRegion="assertive"
                        style={[typography.body, { color: colors.state.danger }]}
                      >
                        {t(`admin.users.suspendDialog.errors.${fieldError}`, {
                          max: MAX_REASON_LENGTH,
                        })}
                      </Text>
                    ) : null}
                  </View>
                  <View style={[styles.actions, { gap: spacing.sm }]}>
                    <QuietButton label={t('admin.users.suspendDialog.cancel')} onPress={onCancel} />
                    <GelButton label={t('admin.users.suspendDialog.continue')} onPress={goOn} />
                  </View>
                </>
              ) : (
                <>
                  <Text
                    accessibilityRole="header"
                    style={[typography.title, { color: colors.text.primary }]}
                  >
                    {t('admin.users.suspendDialog.confirmTitle')}
                  </Text>
                  <Text style={[typography.body, { color: colors.text.primary }]}>
                    {t('admin.users.suspendDialog.confirmMessage', { name, reason: trimmed })}
                  </Text>
                  <View style={[styles.actions, { gap: spacing.sm }]}>
                    <QuietButton
                      label={t('admin.users.suspendDialog.back')}
                      onPress={() => setStep('reason')}
                    />
                    <QuietButton label={t('admin.users.suspendDialog.cancel')} onPress={onCancel} />
                    <GelButton
                      label={t('admin.users.suspendDialog.confirm')}
                      onPress={() => onConfirm(trimmed)}
                    />
                  </View>
                </>
              )}
            </View>
          </GlassPanel>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  veil: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  panel: { width: '100%' },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap' },
});
