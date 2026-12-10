/**
 * TG-62 (PR 4a, review): the letter of an avatar lives once, in shared/ui (ADR-0030: shared does
 * not import features); the direct chat uses that one (see conversationRow.test.ts).
 */
import { initialOf } from './initialOf';

describe('initialOf (TG-62)', () => {
  it('is the first character in capitals, whatever the case or the spaces', () => {
    expect(initialOf('laia')).toBe('L');
    expect(initialOf('  àlex Soler ')).toBe('À');
  });

  it('takes a whole emoji, not half of it', () => {
    expect(initialOf('🌙 Lluna')).toBe('🌙');
  });

  it('is ? when there is no name', () => {
    expect(initialOf('')).toBe('?');
    expect(initialOf('   ')).toBe('?');
  });
});
