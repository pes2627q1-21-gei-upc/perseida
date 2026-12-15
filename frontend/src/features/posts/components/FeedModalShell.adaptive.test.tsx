import { fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import i18n from '../../../shared/i18n';
import { FeedModalShell } from './FeedModalShell';

// TG-940 (disseny): a la fulla de comentaris, en pantalla estreta és una fulla des de baix amb
// barreta per lliscar i sense botó; en pantalla ampla és una targeta centrada amb la creu
// de la targeta; en pantalla ampla, la creu és dins de la targeta, a dalt a la dreta.

const CLOSE = 'Tanca';

// The screen width decides the layout: the test sets whether the screen is wide.
const mockScreen = { wide: false };
jest.mock('../../events/useIsWide', () => ({ useIsWide: () => mockScreen.wide }));

async function renderShell(onClose = jest.fn()) {
  await render(
    <FeedModalShell title="Comentaris" closeLabel={CLOSE} onClose={onClose} adaptive>
      <Text>contingut</Text>
    </FeedModalShell>,
  );
  return onClose;
}

beforeAll(() => {
  i18n.changeLanguage('ca');
});

afterEach(() => {
  mockScreen.wide = false;
});

describe('FeedModalShell adaptive layout (TG-940)', () => {
  it('on a narrow screen shows the grab handle as a bottom sheet, without a close button', async () => {
    mockScreen.wide = false;
    await renderShell();

    expect(screen.getByTestId('feed-sheet-handle')).toBeTruthy();
    expect(screen.queryByRole('button', { name: CLOSE })).toBeNull();
  });

  it('on a wide screen shows a close button in the card header and no grab handle', async () => {
    mockScreen.wide = true;
    const onClose = await renderShell();

    expect(screen.queryByTestId('feed-sheet-handle')).toBeNull();
    expect(screen.getByRole('button', { name: CLOSE })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: CLOSE }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
