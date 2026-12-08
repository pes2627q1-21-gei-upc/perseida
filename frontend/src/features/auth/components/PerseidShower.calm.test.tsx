import { act, render } from '@testing-library/react-native';
import { cancelAnimation, withTiming } from 'react-native-reanimated';

import { PerseidShower, SkyDensity } from './PerseidShower';

// The stand-in of Reanimated with the animations as spies and reduced motion off: here only the
// screen reader decides whether the meteors stand still (TG-833, WCAG 2.2.2).
let mockScreenReader = false;
let reroll: jest.SpyInstance;
jest.mock('../../../shared/ui/useScreenReaderEnabled', () => ({
  useScreenReaderEnabled: () => mockScreenReader,
}));
jest.mock('react-native-reanimated', () => {
  const standIn = jest.requireActual('../../../../__mocks__/react-native-reanimated');
  return {
    __esModule: true,
    ...standIn,
    useReducedMotion: () => false,
    withTiming: jest.fn(standIn.withTiming),
    cancelAnimation: jest.fn(),
  };
});

beforeEach(() => {
  jest.useFakeTimers();
  // Every slot rests 0 ms and every launch is allowed, so a moving sky shows at once.
  jest.spyOn(Math, 'random').mockReturnValue(0);
  mockScreenReader = false;
  jest.clearAllMocks();
  reroll = jest.spyOn(SkyDensity.prototype, 'reroll').mockReturnValue(1000);
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('PerseidShower with a screen reader (TG-833)', () => {
  it('meteors fly when no screen reader is on', async () => {
    await render(<PerseidShower />);
    reroll.mockClear(); // the constructor of the density rolls once

    await act(async () => jest.advanceTimersByTime(1000));

    expect(withTiming).toHaveBeenCalled();
    expect(reroll).toHaveBeenCalled();
  });

  it('with a screen reader on from the start, nothing ever launches', async () => {
    mockScreenReader = true;

    await render(<PerseidShower />);
    reroll.mockClear(); // the constructor of the density rolls once
    await act(async () => jest.advanceTimersByTime(60_000));

    expect(withTiming).not.toHaveBeenCalled();
    expect(reroll).not.toHaveBeenCalled();
  });

  it('stops the meteors and their schedule when a screen reader is switched on later', async () => {
    const { rerender } = await render(<PerseidShower />);
    await act(async () => jest.advanceTimersByTime(1000));
    expect(withTiming).toHaveBeenCalled();
    jest.mocked(cancelAnimation).mockClear();
    jest.mocked(withTiming).mockClear();
    reroll.mockClear();

    mockScreenReader = true;
    await rerender(<PerseidShower />);
    await act(async () => jest.advanceTimersByTime(60_000));

    expect(cancelAnimation).toHaveBeenCalled();
    expect(withTiming).not.toHaveBeenCalled();
    expect(reroll).not.toHaveBeenCalled();
  });
});
