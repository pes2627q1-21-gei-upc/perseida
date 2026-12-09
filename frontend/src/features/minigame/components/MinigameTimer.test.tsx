import { act, render, screen } from '@testing-library/react-native';

import i18n from '../../../shared/i18n';
import { MinigameTimer } from './MinigameTimer';

const START = Date.parse('2026-12-09T10:00:00Z');
const DEADLINE = '2026-12-09T10:01:00Z';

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
    await render(<MinigameTimer deadline={DEADLINE} onTimeUp={jest.fn()} />);

    expect(screen.getByText('1:00')).toBeTruthy();
    expect(screen.getByLabelText('Queden 60 segons')).toBeTruthy();
    await advance(51_000);
    expect(screen.getByText('0:09')).toBeTruthy();
  });

  it('announces the time left only at the marks, not every second', async () => {
    await render(<MinigameTimer deadline={DEADLINE} onTimeUp={jest.fn()} />);

    expect(screen.queryByRole('alert')).toBeNull();
    await advance(30_000);
    expect(screen.getByRole('alert')).toHaveTextContent('Queden 30 segons');
    await advance(1_000);
    expect(screen.queryByRole('alert')).toBeNull();
    await advance(19_000);
    expect(screen.getByRole('alert')).toHaveTextContent('Queden 10 segons');
  });

  it('says when the time is over, once', async () => {
    const onTimeUp = jest.fn();
    await render(<MinigameTimer deadline={DEADLINE} onTimeUp={onTimeUp} />);

    await advance(59_000);
    expect(onTimeUp).not.toHaveBeenCalled();
    await advance(1_000);
    expect(screen.getByText('0:00')).toBeTruthy();
    await advance(5_000);
    expect(onTimeUp).toHaveBeenCalledTimes(1);
  });

  it('stops counting once it is gone', async () => {
    const onTimeUp = jest.fn();
    const view = await render(<MinigameTimer deadline={DEADLINE} onTimeUp={onTimeUp} />);

    view.unmount();
    await advance(61_000);

    expect(onTimeUp).not.toHaveBeenCalled();
  });
});
