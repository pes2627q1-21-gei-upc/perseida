import { type ComponentRef, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Platform,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { errorMessage } from '../../../shared/errors';
import { readingMaxWidth, useTheme } from '../../../shared/theme';
import { GelButton, GlassPanel, QuietButton } from '../../../shared/ui';

/**
 * `onRetry` is only given for retryable errors (gestio-errors): the rest show just the message.
 * `onDismiss` adds a button to close an error that is not about the data of the screen, such as
 * the event of a reminder that is no longer available. `message` replaces the text of the `code`
 * when the generic one would be wrong for this screen.
 */
type Props =
  | { state: 'loading' }
  | { state: 'empty'; message: string }
  | {
      state: 'error';
      code: string;
      message?: string;
      onRetry?: () => void;
      onDismiss?: () => void;
    }
  | { state: 'noLocation'; onShowAgenda: () => void };

/**
 * Loading, empty and error states of the events map (TG-52, criterion 5): a glass panel in the
 * middle of the map, so the map stays in view. The messages are read out by screen
 * readers as they appear.
 */
export function MapStatus(props: Props) {
  const { t } = useTranslation();
  const { colors, spacing, typography } = useTheme();
  // `onRetry` is only given for retryable errors, so it also picks the generic message.
  let error: string | undefined;
  if (props.state === 'error') {
    error = props.message ?? errorMessage(t, props.code, props.onRetry !== undefined);
  }

  useEffect(() => {
    // Android reads the live region by itself; iOS needs an explicit announcement.
    if (error && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(error);
  }, [error]);

  const alertRef = useRef<ComponentRef<typeof Text>>(null);
  const dismissible = props.state === 'error' && props.onDismiss !== undefined;

  useEffect(() => {
    // A dismissible error comes up by itself (a reminder of an event that is gone): take the focus.
    const alert = alertRef.current;
    if (!dismissible || !alert) return;
    if (Platform.OS !== 'web') {
      AccessibilityInfo.sendAccessibilityEvent(alert, 'focus');
      return;
    }
    // On the web the ref is the DOM node, which is not focusable by default.
    const node = alert as unknown as HTMLElement;
    node.tabIndex = -1;
    node.focus?.();
  }, [dismissible]);

  const textStyle = [typography.body, styles.text, { color: colors.text.primary }];

  return (
    <View pointerEvents="box-none" style={[styles.center, { padding: spacing.md }]}>
      <View style={[styles.column, { maxWidth: readingMaxWidth }]}>
        <GlassPanel>
          <View style={[styles.content, { gap: spacing.md }]}>
            {props.state === 'loading' && (
              <ActivityIndicator
                size="large"
                color={colors.text.primary}
                accessibilityLabel={t('events.loading')}
              />
            )}
            {props.state === 'empty' && (
              <Text accessibilityLiveRegion="polite" style={textStyle}>
                {props.message}
              </Text>
            )}
            {props.state === 'error' && (
              <>
                <Text
                  ref={alertRef}
                  accessibilityRole="alert"
                  accessibilityLiveRegion="polite"
                  style={textStyle}
                >
                  {error}
                </Text>
                {props.onRetry && (
                  <GelButton
                    label={t('events.retry')}
                    accessibilityHint={t('events.retryHint')}
                    onPress={props.onRetry}
                  />
                )}
                {props.onDismiss && (
                  <QuietButton label={t('notifications.dismiss')} onPress={props.onDismiss} />
                )}
              </>
            )}
            {props.state === 'noLocation' && (
              <>
                <Text accessibilityLiveRegion="polite" style={textStyle}>
                  {t('events.empty.noLocation')}
                </Text>
                <QuietButton label={t('events.empty.showAgenda')} onPress={props.onShowAgenda} />
              </>
            )}
          </View>
        </GlassPanel>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  column: { width: '100%' },
  content: { alignItems: 'center' },
  text: { textAlign: 'center' },
});
