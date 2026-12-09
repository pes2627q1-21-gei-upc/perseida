import { complete, finalResult, ME, OTHER } from '../../../../__mocks__/minigame';
import { resultFor, rightAnswers, secondsLeft } from './minigame';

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
  const deadline = '2026-12-09T10:01:00Z';
  const at = (iso: string) => Date.parse(iso);

  it('rounds the seconds up, so 0 means the time is over', () => {
    expect(secondsLeft(deadline, at('2026-12-09T10:00:00Z'))).toBe(60);
    expect(secondsLeft(deadline, at('2026-12-09T10:00:59.200Z'))).toBe(1);
    expect(secondsLeft(deadline, at('2026-12-09T10:01:00Z'))).toBe(0);
  });

  it('never goes below zero', () => {
    expect(secondsLeft(deadline, at('2026-12-09T10:05:00Z'))).toBe(0);
  });
});

describe('rightAnswers', () => {
  it('counts the answers that match the right option; unanswered ones do not count', () => {
    expect(rightAnswers([0, 1, null, 3], [0, 2, 2, 3])).toBe(2);
  });
});
