import { render, screen } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';
import { withDelay, withTiming } from 'react-native-reanimated';

import { duration, spacing } from '../../../../shared/theme';
import { MAX_STAGGER_INDEX, Reveal, revealDelay } from './Reveal';

// The stand-in of Reanimated, with the animations as spies and reduced motion under control.
let mockReduceMotion = false;
jest.mock('react-native-reanimated', () => {
  const standIn = jest.requireActual('../../../../../__mocks__/react-native-reanimated');
  return {
    __esModule: true,
    ...standIn,
    useReducedMotion: () => mockReduceMotion,
    withTiming: jest.fn(standIn.withTiming),
    withDelay: jest.fn(standIn.withDelay),
  };
});

afterEach(() => {
  mockReduceMotion = false;
  jest.clearAllMocks();
});

const style = () => StyleSheet.flatten(screen.getByTestId('reveal').props.style);

describe('revealDelay', () => {
  it('staggers by half the fast duration, from the first to the fourth', () => {
    expect(revealDelay(0)).toBe(0);
    expect(revealDelay(1)).toBe(duration.fast / 2);
    expect(revealDelay(2)).toBe(duration.fast);
    expect(revealDelay(3)).toBe((duration.fast / 2) * 3);
  });

  it('the ones after the fourth come in with the fourth, so the whole entrance stays under the slow duration', () => {
    expect(MAX_STAGGER_INDEX).toBe(3);
    expect(revealDelay(4)).toBe(revealDelay(3));
    expect(revealDelay(40)).toBe(revealDelay(3));
    expect(revealDelay(MAX_STAGGER_INDEX) + duration.base).toBeLessThanOrEqual(duration.slow);
  });
});

describe('Reveal', () => {
  it('shows its content', async () => {
    await render(
      <Reveal index={0}>
        <Text>content</Text>
      </Reveal>,
    );

    expect(screen.getByText('content')).toBeOnTheScreen();
  });

  it('starts hidden and a step lower, and comes in with an ease-out after its delay', async () => {
    await render(
      <Reveal index={2}>
        <Text>content</Text>
      </Reveal>,
    );

    expect(style().opacity).toBe(0);
    expect(style().transform).toEqual([{ translateY: spacing.md }]);
    expect(withTiming).toHaveBeenCalledWith(1, {
      duration: duration.base,
      easing: expect.anything(),
    });
    expect(withDelay).toHaveBeenCalledWith(revealDelay(2), expect.anything());
  });

  it('with reduced motion it is already in its final place, with no animation', async () => {
    mockReduceMotion = true;

    await render(
      <Reveal index={2}>
        <Text>content</Text>
      </Reveal>,
    );

    expect(style().opacity).toBe(1);
    expect(style().transform).toEqual([{ translateY: 0 }]);
    expect(withTiming).not.toHaveBeenCalled();
    expect(withDelay).not.toHaveBeenCalled();
  });

  it('is the first of the stagger when it has no index', async () => {
    await render(
      <Reveal>
        <Text>content</Text>
      </Reveal>,
    );

    expect(withDelay).toHaveBeenCalledWith(0, expect.anything());
  });
});
