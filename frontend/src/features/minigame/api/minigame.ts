import { api } from '../../../shared/api/client';
import type { components } from '../../../shared/api/schema';
import { AppError } from '../../../shared/errors';
import type { Language } from '../../../shared/i18n';
import { withSession } from '../../auth/api/authorized';

export type Challenge = components['schemas']['ChallengeResponse'];
export type ChallengeResult = components['schemas']['ChallengeResultResponse'];
export type Round = components['schemas']['RoundResponse'];
export type RoundOutcome = components['schemas']['AnswersResponse'];

function invalidResponse(status: number): AppError {
  // 2xx without a body: treat as an unusable response, not as a crash.
  return new AppError({ kind: 'http', code: 'INVALID_RESPONSE', status, retryable: false });
}

/** Challenges `opponentId`, someone the session has a direct conversation with (TG-97). */
export async function createChallenge(opponentId: string): Promise<Challenge> {
  return withSession(async (headers) => {
    const { data, response } = await api.POST('/api/minigame/challenges', {
      headers,
      body: { opponent_id: opponentId },
    });
    if (!data) throw invalidResponse(response.status);
    return data;
  });
}

/** Where the challenge is for the session and, once both have played, its result. */
export async function getChallenge(challengeId: string): Promise<Challenge> {
  return withSession(async (headers) => {
    const { data, response } = await api.GET('/api/minigame/challenges/{challenge_id}', {
      params: { path: { challenge_id: challengeId } },
      headers,
    });
    if (!data) throw invalidResponse(response.status);
    return data;
  });
}

/**
 * The round of the challenge in `lang`, without the answers; the server starts the minute now.
 * Asked again before answering, it gives the same round with the same start.
 */
export async function startRound(
  challengeId: string,
  lang: Language,
  untimed: boolean,
): Promise<Round> {
  return withSession(async (headers) => {
    const { data, response } = await api.POST('/api/minigame/challenges/{challenge_id}/round', {
      params: { path: { challenge_id: challengeId }, query: { lang } },
      headers,
      body: { untimed },
    });
    if (!data) throw invalidResponse(response.status);
    return data;
  });
}

/** Sends the chosen option of each question (null if unanswered); the server scores them. */
export async function answerRound(
  challengeId: string,
  answers: (number | null)[],
): Promise<RoundOutcome> {
  return withSession(async (headers) => {
    const { data, response } = await api.POST('/api/minigame/challenges/{challenge_id}/answers', {
      params: { path: { challenge_id: challengeId } },
      headers,
      body: { answers },
    });
    if (!data) throw invalidResponse(response.status);
    return data;
  });
}
