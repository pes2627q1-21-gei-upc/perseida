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

// The system's reduced-motion setting: the sheet appears at once instead of sliding up.
const mockMotion = { reduced: false };
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  ...jest.requireActual('../../../../__mocks__/react-native-reanimated'),
  useReducedMotion: () => mockMotion.reduced,
}));

// The Modal the shell renders, so the test can read the props it was given.
const mockModal: {
  props: { animationType?: string; transparent?: boolean; onRequestClose?: unknown };
} = { props: {} };
jest.mock('react-native/Libraries/Modal/Modal', () => {
  const React = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  return {
    __esModule: true,
    default: (props: { visible?: boolean; children?: unknown; animationType?: string }) => {
      mockModal.props = props;
      return props.visible ? React.createElement(View, null, props.children) : null;
    },
  };
});

function modalAnimation() {
  return mockModal.props.animationType;
}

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
  mockMotion.reduced = false;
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

  it('exposes the narrow header as a heading with the title as its label', async () => {
    mockScreen.wide = false;
    await renderShell();

    const header = screen.getByTestId('feed-sheet-header');
    expect(header.props.accessibilityRole).toBe('header');
    expect(header.props.accessibilityLabel).toBe('Comentaris');
  });

  it('shows the narrow sheet without animation when the system asks for reduced motion', async () => {
    mockScreen.wide = false;
    mockMotion.reduced = true;
    await renderShell();

    expect(modalAnimation()).toBe('none');
  });

  it('slides the narrow sheet in when reduced motion is off', async () => {
    mockScreen.wide = false;
    await renderShell();

    expect(modalAnimation()).toBe('slide');
  });

  it('marks the sheet as the modal view on both layouts, so the rest of the screen is hidden', async () => {
    mockScreen.wide = false;
    await renderShell();
    expect(screen.getByTestId('feed-sheet').props.accessibilityViewIsModal).toBe(true);

    mockScreen.wide = true;
    await renderShell();
    expect(screen.getByTestId('feed-sheet').props.accessibilityViewIsModal).toBe(true);
  });

  it('gives the Modal a transparent view and a back-button handler', async () => {
    mockScreen.wide = false;
    await renderShell();

    expect(mockModal.props.transparent).toBe(true);
    expect(typeof mockModal.props.onRequestClose).toBe('function');
  });

  it('does not animate the card on a wide screen with reduced motion, as a fade is still motion', async () => {
    mockScreen.wide = true;
    mockMotion.reduced = true;
    await renderShell();

    expect(modalAnimation()).toBe('none');
  });

  it('does not nest two headings on the web: only the header carries the heading role', async () => {
    mockScreen.wide = false;
    await renderShell();

    expect(screen.getByText('Comentaris').props.accessibilityRole).toBeUndefined();
  });
});
