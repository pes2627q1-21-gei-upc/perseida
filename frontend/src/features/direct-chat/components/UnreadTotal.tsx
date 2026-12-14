import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AccessibilityInfo, Platform, StyleSheet, Text } from 'react-native';

import { UnreadBadge } from './UnreadBadge';

/**
 * The unread private messages in all (TG-65), beside the title of the list. `count` is undefined
 * until it is known: the first total is a baseline, and only its changes are announced (iOS has
 * no live regions; on Android the badge is one, and a hidden text says that none is left).
 */
export function UnreadTotal({ count }: { count: number | undefined }) {
  const { t } = useTranslation();
  const [state, setState] = useState<{ previous?: number; notice?: number }>({});
  if (count !== undefined && state.previous !== count) {
    setState({ previous: count, notice: state.previous === undefined ? undefined : count });
  }
  useEffect(() => {
    if (Platform.OS === 'ios' && state.notice !== undefined) {
      AccessibilityInfo.announceForAccessibility(t('directChat.unread', { count: state.notice }));
    }
  }, [t, state.notice]);

  const live = Platform.OS === 'android' && state.notice !== undefined;
  return (
    <>
      <UnreadBadge count={count ?? 0} live={live} />
      {live && count === 0 && (
        <Text accessibilityLiveRegion="polite" style={styles.srOnly}>
          {t('directChat.unread', { count: 0 })}
        </Text>
      )}
    </>
  );
}

// Purely visual styles, left out of mutation testing on purpose (convencions/testing.md).
// Stryker disable all
const styles = StyleSheet.create({
  srOnly: { position: 'absolute', top: 0, left: 0, width: 1, height: 1, overflow: 'hidden' },
});
// Stryker restore all
