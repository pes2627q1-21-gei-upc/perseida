// Simulated minigame API responses for the minigame tests (TG-97). Same shape as the
// OpenAPI of the backend (/api/minigame/*).

export const ME = '01900000-0000-7000-8000-000000000001';
export const OTHER = '01900000-0000-7000-8000-000000000002';
export const CHALLENGE_ID = '01900000-0000-7000-8000-0000000000c1';

export const toPlay = {
  id: CHALLENGE_ID,
  challenger_id: OTHER,
  opponent_id: ME,
  created_at: '2026-12-09T10:00:00Z',
  expires_at: '2026-12-11T10:00:00Z',
  status: 'to_play',
  my_score: null,
  result: null,
} as const;

export const waiting = { ...toPlay, status: 'waiting', my_score: 6 } as const;

export const expired = { ...toPlay, status: 'expired' } as const;

export const finalResult = {
  challenger_score: 5,
  opponent_score: 7,
  winner_id: ME,
  challenger_untimed: true,
  opponent_untimed: false,
} as const;

export const complete = {
  ...toPlay,
  status: 'complete',
  my_score: 7,
  result: finalResult,
} as const;

export const questions = Array.from({ length: 10 }, (_, index) => ({
  statement: `Pregunta ${index + 1}?`,
  options: [`A${index + 1}`, `B${index + 1}`, `C${index + 1}`, `D${index + 1}`],
}));

export function round(deadline: string | null) {
  return {
    challenge_id: CHALLENGE_ID,
    language: 'ca',
    questions,
    started_at: '2026-12-09T10:00:00Z',
    untimed: deadline === null,
    time_limit_seconds: deadline === null ? null : 60,
    deadline,
    seconds_left: deadline === null ? null : 60,
  };
}

export const outcome = {
  score: 7,
  timed_out: false,
  answers: [0, 0, 0, 0, 0, 0, 0, 1, 1, 1],
  correct_options: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  best_score: 7,
  record_beaten: true,
  result: null,
} as const;
