import { act, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';

import i18n from '../../../shared/i18n';
import { MinigameTimer } from './MinigameTimer';

const START = Date.parse('2026-12-09T10:00:00Z');
// The local instant when the minute ends, worked out from the seconds the server gave.
const DEADLINE_AT = START + 60_000;

beforeEach(async () => {
  await i18n.changeLanguage('ca');
  jest.useFakeTimers({ now: START });
});

afterEach(() => {
  jest.useRealTimers();
});

async function advance(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

describe('MinigameTimer (TG-97)', () => {
  it('shows minutes and seconds left, with the seconds in its accessible name', async () => {
    await render(<MinigameTimer deadlineAt={DEADLINE_AT} onTimeUp={jest.fn()} />);

    expect(screen.getByText('1:00')).toBeTruthy();
    expect(screen.getByLabelText('Queden 60 segons')).toBeTruthy();
    await advance(51_000);
    expect(screen.getByText('0:09')).toBeTruthy();
  });

  it('announces the time left only at the marks, not every second', async () => {
    await render(<MinigameTimer deadlineAt={DEADLINE_AT} onTimeUp={jest.fn()} />);

    expect(screen.queryByRole('alert')).toBeNull();
    await advance(30_000);
    expect(screen.getByRole('alert')).toHaveTextContent('Queden 30 segons');
    await advance(1_000);
    expect(screen.queryByRole('alert')).toBeNull();
    await advance(19_000);
    expect(screen.getByRole('alert')).toHaveTextContent('Queden 10 segons');
  });

  it('reads the marks out on iOS too (WCAG 4.1.3)', async () => {
    // jest-expo already mocks it: spying on it keeps the calls of earlier tests.
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    announce.mockClear();
    await render(<MinigameTimer deadlineAt={DEADLINE_AT} onTimeUp={jest.fn()} />);

    await advance(29_000);
    expect(announce).not.toHaveBeenCalled();
    await advance(1_000);
    expect(announce).toHaveBeenCalledWith('Queden 30 segons');
    await advance(20_000);
    expect(announce).toHaveBeenLastCalledWith('Queden 10 segons');
    expect(announce).toHaveBeenCalledTimes(2);
  });

  it('says when the time is over, once', async () => {
    const onTimeUp = jest.fn();
    await render(<MinigameTimer deadlineAt={DEADLINE_AT} onTimeUp={onTimeUp} />);

    await advance(59_000);
    expect(onTimeUp).not.toHaveBeenCalled();
    await advance(1_000);
    expect(screen.getByText('0:00')).toBeTruthy();
    await advance(5_000);
    expect(onTimeUp).toHaveBeenCalledTimes(1);
  });

  it('stops counting once it is gone', async () => {
    const onTimeUp = jest.fn();
    const view = await render(<MinigameTimer deadlineAt={DEADLINE_AT} onTimeUp={onTimeUp} />);

    await view.unmount();
    await advance(61_000);

    expect(onTimeUp).not.toHaveBeenCalled();
  });
});
