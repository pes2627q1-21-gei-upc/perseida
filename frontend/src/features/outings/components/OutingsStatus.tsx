import { Plus } from 'phosphor-react-native';
import { useEffect } from 'react';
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
import { iconSizes, readingMaxWidth, useTheme } from '../../../shared/theme';
import { GelButton, GelIconButton, GlassPanel } from '../../../shared/ui';

/**
 * `onRetry` is only given for retryable errors (gestio-errors): the rest show just the message.
 * The empty list offers the way to create the first outing with `onCreate` (TG-868).
 */
type Props =
  | { state: 'loading' }
  | { state: 'empty'; message: string; onCreate: () => void }
  | { state: 'error'; code: string; onRetry?: () => void };

/**
 * Loading, empty and error states of the outings screens (TG-629): a glass panel in the middle
 * of the screen. The messages are read out by screen readers as they appear.
 */
export function OutingsStatus(props: Props) {
  const { t } = useTranslation();
  const { colors, spacing, typography } = useTheme();
  const error =
    props.state === 'error' ? errorMessage(t, props.code, props.onRetry !== undefined) : undefined;

  useEffect(() => {
    // Android reads the live region by itself; iOS needs an explicit announcement.
    if (error && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(error);
  }, [error]);

  const textStyle = [typography.body, styles.text, { color: colors.text.primary }];

  return (
    <View pointerEvents="box-none" style={[styles.center, { padding: spacing.md }]}>
      <View style={[styles.column, { maxWidth: readingMaxWidth }]}>
        <GlassPanel action={props.state === 'empty'}>
          <View style={[styles.content, { gap: spacing.md }]}>
            {props.state === 'loading' && (
              <ActivityIndicator
                size="large"
                color={colors.text.primary}
                accessibilityLabel={t('outings.loading')}
              />
            )}
            {props.state === 'empty' && (
              <>
                <Text
                  accessibilityLiveRegion="polite"
                  // Stryker disable next-line all: visual only.
                  style={[typography.title, styles.text, { color: colors.text.primary }]}
                >
                  {props.message}
                </Text>
                <GelIconButton
                  label={t('outings.new')}
                  onPress={props.onCreate}
                  large
                  icon={<Plus size={iconSizes.lg} color={colors.gel.text} weight="bold" />}
                />
              </>
            )}
            {props.state === 'error' && (
              <>
                <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={textStyle}>
                  {error}
                </Text>
                {props.onRetry && <GelButton label={t('outings.retry')} onPress={props.onRetry} />}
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
