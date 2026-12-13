import { complete, finalResult, ME, OTHER } from '../../../../__mocks__/minigame';
import { localDeadline, resultFor, secondsLeft } from './minigame';

describe('resultFor (TG-97)', () => {
  it('reads the result from the side of the opponent who won', () => {
    expect(resultFor(complete, finalResult, ME)).toEqual({
      outcome: 'won',
      myScore: 7,
      otherScore: 5,
      otherUntimed: true,
    });
  });

  it('reads the result from the side of the challenger who lost', () => {
    expect(resultFor(complete, finalResult, OTHER)).toEqual({
      outcome: 'lost',
      myScore: 5,
      otherScore: 7,
      otherUntimed: false,
    });
  });

  it('is a draw when there is no winner', () => {
    const draw = { ...finalResult, opponent_score: 5, winner_id: null };

    expect(resultFor(complete, draw, ME).outcome).toBe('draw');
  });
});

describe('secondsLeft', () => {
  const at = (iso: string) => Date.parse(iso);
  const deadlineAt = at('2026-12-09T10:01:00Z');

  it('rounds the seconds up, so 0 means the time is over', () => {
    expect(secondsLeft(deadlineAt, at('2026-12-09T10:00:00Z'))).toBe(60);
    expect(secondsLeft(deadlineAt, at('2026-12-09T10:00:59.200Z'))).toBe(1);
    expect(secondsLeft(deadlineAt, at('2026-12-09T10:01:00Z'))).toBe(0);
  });

  it('never goes below zero', () => {
    expect(secondsLeft(deadlineAt, at('2026-12-09T10:05:00Z'))).toBe(0);
  });
});

describe('localDeadline (review of PR #285)', () => {
  it('ends the minute by the seconds the server gave, whatever the clock of the phone says', () => {
    // A phone two hours behind still gets its 45 seconds.
    const receivedAt = Date.parse('2026-12-09T08:00:00Z');

    expect(localDeadline(45, receivedAt)).toBe(receivedAt + 45_000);
  });
});
