import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Text } from 'react-native';

import { errorMessage } from '../../../shared/errors';
import { DEFAULT_LANGUAGE, type Language, SUPPORTED_LANGUAGES } from '../../../shared/i18n';
import { useTheme } from '../../../shared/theme';
import { GelButton, GlassPanel, SkyBackground, StatusPanel, TopBar } from '../../../shared/ui';
import { useCurrentUser } from '../../auth/hooks/useCurrentUser';
import { QuizPage } from '../../quiz/components/QuizPage';
import type { Challenge } from '../api/minigame';
import { useAnswerRound, useChallenge, useStartRound } from '../hooks/useMinigame';
import { resultFor, ROUND_SIZE } from '../model/minigame';
import { MinigameIntro } from './MinigameIntro';
import { MinigameOutcome } from './MinigameOutcome';
import { MinigameResult } from './MinigameResult';
import { MinigameRound } from './MinigameRound';

interface Props {
  challengeId: string;
  /** Name of the other player, when the screen is opened from the chat. */
  opponentName?: string;
  onBack: () => void;
}

/** After these the challenge on screen is out of date: it is read again. */
const RELOAD_CODES: ReadonlySet<string> = new Set([
  'MINIGAME_ALREADY_PLAYED',
  'MINIGAME_CHALLENGE_EXPIRED',
  'MINIGAME_NOT_STARTED',
]);

function appLanguage(code: string): Language {
  return SUPPORTED_LANGUAGES.find((language) => language === code) ?? DEFAULT_LANGUAGE;
}

/**
 * A minigame challenge (TG-97): the rules and the start, the round, the session's score and,
 * once both have played, who won. The server keeps the round and scores the answers.
 */
export function MinigameScreen({ challengeId, opponentName, onBack }: Props) {
  const { t, i18n } = useTranslation();
  const { colors, typography } = useTheme();
  const lang = appLanguage(i18n.language);
  const challenge = useChallenge(challengeId);
  const me = useCurrentUser().data?.id;
  const start = useStartRound(challengeId, lang);
  const answer = useAnswerRound(challengeId);
  // Two quick taps must not ask for the round or send the answers twice (as in the quiz, TG-653).
  const busy = useRef(false);
  const [barBottom, setBarBottom] = useState(0);
  const name = opponentName || t('minigame.opponentFallback');
  const texts = {
    loadingLabel: t('minigame.loadingLabel'),
    retry: t('minigame.retry'),
    retryHint: t('minigame.retryHint'),
  };

  function once(run: (done: () => void) => void) {
    if (busy.current) return;
    busy.current = true;
    run(() => {
      busy.current = false;
    });
  }

  function onStart(untimed: boolean) {
    once((done) =>
      start.mutate(
        { untimed },
        {
          onSettled: done,
          onError: (error) => {
            if (RELOAD_CODES.has(error.code)) void challenge.refetch();
          },
        },
      ),
    );
  }

  function onSubmit(answers: (number | null)[]) {
    once((done) =>
      answer.mutate(answers, {
        onSettled: done,
        onError: (error) => {
          if (RELOAD_CODES.has(error.code)) start.reset();
        },
      }),
    );
  }

  const text = [typography.body, { color: colors.text.primary }];
  const back = <GelButton label={t('minigame.backToChat')} onPress={onBack} />;

  function settled(current: Challenge) {
    if (current.result && me)
      return (
        <MinigameResult
          result={resultFor(current, current.result, me)}
          name={name}
          total={ROUND_SIZE}
        />
      );
    return null;
  }

  let content;
  if (answer.data) {
    // Just played: the score now, and the result if the other had already played.
    const current = challenge.data;
    content = (
      <QuizPage topInset={barBottom}>
        <MinigameOutcome outcome={answer.data} total={ROUND_SIZE} />
        {answer.data.result && current && me ? (
          <MinigameResult
            result={resultFor(current, answer.data.result, me)}
            name={name}
            total={ROUND_SIZE}
          />
        ) : (
          <GlassPanel>
            <Text style={text}>{t('minigame.outcome.waiting', { name })}</Text>
          </GlassPanel>
        )}
        {back}
      </QuizPage>
    );
  } else if (start.data) {
    const sendError = answer.error;
    content = (
      <MinigameRound
        round={start.data}
        sending={answer.isPending}
        onSubmit={onSubmit}
        topInset={barBottom}
        error={sendError ? errorMessage(t, sendError.code, sendError.retryable) : undefined}
      />
    );
  } else if (challenge.error && !challenge.isFetching) {
    const error = challenge.error;
    content = (
      <StatusPanel
        state="error"
        code={error.code}
        onRetry={error.retryable ? () => void challenge.refetch() : undefined}
        texts={texts}
      />
    );
  } else if (!challenge.data) {
    content = <StatusPanel state="loading" texts={texts} />;
  } else {
    const current = challenge.data;
    const startError = start.error;
    if (current.status === 'to_play') {
      content = (
        <MinigameIntro
          expiresAt={current.expires_at}
          starting={start.isPending}
          onStart={onStart}
          topInset={barBottom}
          error={startError ? errorMessage(t, startError.code, startError.retryable) : undefined}
        />
      );
    } else {
      const message = {
        waiting: t('minigame.outcome.waitingScore', {
          score: current.my_score ?? 0,
          total: ROUND_SIZE,
          name,
        }),
        expired: t('minigame.expired'),
        complete: null,
      }[current.status];
      content = (
        <QuizPage topInset={barBottom}>
          {settled(current)}
          {message ? (
            <GlassPanel>
              <Text style={text}>{message}</Text>
            </GlassPanel>
          ) : null}
          {back}
        </QuizPage>
      );
    }
  }

  return (
    <SkyBackground>
      <TopBar
        title={t('minigame.title')}
        testID="minigame-top-bar"
        onBack={onBack}
        onLayout={setBarBottom}
      />
      {content}
    </SkyBackground>
  );
}
