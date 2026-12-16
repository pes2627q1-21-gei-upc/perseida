import type { Challenge, ChallengeResult } from '../api/minigame';

/** Questions of a round, as the server fixes them. */
export const ROUND_SIZE = 10;

export type Outcome = 'won' | 'lost' | 'draw';

/** How the challenge ended for `myId`, and the scores and untimed play from each side. */
export interface MyResult {
  outcome: Outcome;
  myScore: number;
  otherScore: number;
  /** The other player played without a time limit (WCAG 2.2.1): said next to the result. */
  otherUntimed: boolean;
}

/** The result seen from `myId`, who is the challenger or the opponent of `challenge`. */
export function resultFor(
  challenge: Pick<Challenge, 'challenger_id'>,
  result: ChallengeResult,
  myId: string,
): MyResult {
  const challenger = challenge.challenger_id === myId;
  let outcome: Outcome = 'draw';
  if (result.winner_id !== null) outcome = result.winner_id === myId ? 'won' : 'lost';
  return {
    outcome,
    myScore: challenger ? result.challenger_score : result.opponent_score,
    otherScore: challenger ? result.opponent_score : result.challenger_score,
    otherUntimed: challenger ? result.opponent_untimed : result.challenger_untimed,
  };
}

/** Whole seconds left until `deadlineAt` (local ms) at `now`, never below zero. */
export function secondsLeft(deadlineAt: number, now: number = Date.now()): number {
  return Math.max(0, Math.ceil((deadlineAt - now) / 1000));
}

/**
 * The local instant when the minute ends: the seconds the server gave, counted from when the
 * round arrived. The clock of the phone may be wrong (review of PR #285).
 */
export function localDeadline(secondsLeftOnServer: number, receivedAt: number): number {
  return receivedAt + secondsLeftOnServer * 1000;
}
