import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { useAnnounceOnIos } from '../../../shared/a11y/useAnnounceOnIos';
import { useTheme } from '../../../shared/theme';
import { secondsLeft } from '../model/minigame';

interface Props {
  /** Local instant (ms) when the answers stop counting, from the seconds the server gave. */
  deadlineAt: number;
  /** Called once when the time is over. */
  onTimeUp: () => void;
}

/** Seconds read aloud only at these marks, not every second (WCAG 4.1.3 without noise). */
const ANNOUNCED = new Set([30, 10]);

/** The countdown of a timed play, from the seconds the server gave (TG-97). */
export function MinigameTimer({ deadlineAt, onTimeUp }: Props) {
  const { t } = useTranslation();
  const { colors, typography } = useTheme();
  const [left, setLeft] = useState(() => secondsLeft(deadlineAt));
  const onTimeUpRef = useRef(onTimeUp);
  useEffect(() => {
    onTimeUpRef.current = onTimeUp;
  });

  useEffect(() => {
    let fired = false;
    const tick = () => {
      const now = secondsLeft(deadlineAt);
      setLeft(now);
      if (now === 0 && !fired) {
        fired = true;
        onTimeUpRef.current();
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [deadlineAt]);

  const label = t('minigame.round.timeLeft', { count: left });
  const announced = ANNOUNCED.has(left);
  // Android reads the live region; iOS needs the announcement (WCAG 4.1.3).
  useAnnounceOnIos(announced ? label : undefined);
  return (
    <View>
      <Text
        accessibilityRole="timer"
        accessibilityLabel={label}
        style={[typography.headline, { color: colors.text.primary, textAlign: 'center' }]}
      >
        {`${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`}
      </Text>
      {announced ? (
        <Text
          accessibilityLiveRegion="polite"
          accessibilityRole="alert"
          style={[typography.caption, { color: colors.text.primary, textAlign: 'center' }]}
        >
          {label}
        </Text>
      ) : null}
    </View>
  );
}
