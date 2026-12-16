import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Switch, Text, View } from 'react-native';

import { useTheme } from '../../../shared/theme';
import { GelButton, GlassPanel } from '../../../shared/ui';
import { dateTimeFormat } from '../../chat/dateFormat';
import { QuizAlert, QuizPage } from '../../quiz/components/QuizPage';

interface Props {
  /** ISO instant until when the challenge can be played. */
  expiresAt: string;
  starting: boolean;
  onStart: (untimed: boolean) => void;
  topInset: number;
  /** Translated text of the last failed start, if any. */
  error?: string;
}

/**
 * Before the round (TG-97): the rules, the option to play without a time limit (WCAG 2.2.1)
 * and the start button. The minute starts on the server when the round is asked for.
 */
export function MinigameIntro({ expiresAt, starting, onStart, topInset, error }: Props) {
  const { t, i18n } = useTranslation();
  const { colors, spacing, typography } = useTheme();
  const [untimed, setUntimed] = useState(false);
  const until = dateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(expiresAt),
  );
  const text = [typography.body, { color: colors.text.primary }];

  return (
    <QuizPage topInset={topInset}>
      <GlassPanel>
        <View style={{ gap: spacing.sm }}>
          <Text style={[typography.bodyStrong, { color: colors.text.primary }]}>
            {t('minigame.intro.rules')}
          </Text>
          <Text style={text}>
            {untimed ? t('minigame.intro.noLimit') : t('minigame.intro.timeLimit')}
          </Text>
          <Text style={text}>{t('minigame.intro.expires', { date: until })}</Text>
        </View>
      </GlassPanel>

      <GlassPanel>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <Text style={[text, { flex: 1 }]}>{t('minigame.intro.untimed')}</Text>
          <Switch
            accessibilityLabel={t('minigame.intro.untimed')}
            accessibilityHint={t('minigame.intro.untimedHint')}
            value={untimed}
            onValueChange={setUntimed}
            disabled={starting}
          />
        </View>
      </GlassPanel>

      {error ? <QuizAlert message={error} /> : null}

      <GelButton
        label={t('minigame.intro.start')}
        busy={starting}
        onPress={() => onStart(untimed)}
      />
    </QuizPage>
  );
}
