import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { useTheme } from '../../../shared/theme';
import { secondsLeft } from '../model/minigame';

interface Props {
  /** ISO instant when the answers stop counting. */
  deadline: string;
  /** Called once when the time is over. */
  onTimeUp: () => void;
}

/** Seconds read aloud only at these marks, not every second (WCAG 4.1.3 without noise). */
const ANNOUNCED = new Set([30, 10]);

/** The countdown of a timed play, from the deadline the server gave (TG-97). */
export function MinigameTimer({ deadline, onTimeUp }: Props) {
  const { t } = useTranslation();
  const { colors, typography } = useTheme();
  const [left, setLeft] = useState(() => secondsLeft(deadline));
  const onTimeUpRef = useRef(onTimeUp);
  useEffect(() => {
    onTimeUpRef.current = onTimeUp;
  });

  useEffect(() => {
    let fired = false;
    const tick = () => {
      const now = secondsLeft(deadline);
      setLeft(now);
      if (now === 0 && !fired) {
        fired = true;
        onTimeUpRef.current();
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [deadline]);

  const label = t('minigame.round.timeLeft', { count: left });
  return (
    <View>
      <Text
        accessibilityRole="timer"
        accessibilityLabel={label}
        style={[typography.headline, { color: colors.text.primary, textAlign: 'center' }]}
      >
        {`${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`}
      </Text>
      {ANNOUNCED.has(left) ? (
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
