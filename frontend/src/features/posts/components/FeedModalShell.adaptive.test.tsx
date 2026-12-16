import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';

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

function styleOf(node: { props: { style?: unknown } }) {
  return StyleSheet.flatten(node.props.style as never) as Record<string, unknown>;
}

async function renderPlainShell(props: { closeButton?: boolean } = {}) {
  const onClose = jest.fn();
  await render(
    <FeedModalShell title="Comentaris" closeLabel={CLOSE} onClose={onClose} {...props}>
      <Text>contingut</Text>
    </FeedModalShell>,
  );
  return onClose;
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

  it('keeps the card fading in on a wide screen when motion is not reduced', async () => {
    mockScreen.wide = true;
    await renderShell();

    expect(modalAnimation()).toBe('fade');
  });

  it('closes from the Modal back handler', async () => {
    mockScreen.wide = false;
    const onClose = await renderShell();

    (mockModal.props.onRequestClose as () => void)();

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('offers a single escape action on the narrow header, labelled with the close label', async () => {
    mockScreen.wide = false;
    await renderShell();

    expect(screen.getByTestId('feed-sheet-header').props.accessibilityActions).toEqual([
      { name: 'escape', label: CLOSE },
    ]);
  });

  it('closes on the escape action and ignores any other accessibility action', async () => {
    mockScreen.wide = false;
    const onClose = await renderShell();
    const act = screen.getByTestId('feed-sheet-header').props.onAccessibilityAction;

    act({ nativeEvent: { actionName: 'activate' } });
    expect(onClose).not.toHaveBeenCalled();

    act({ nativeEvent: { actionName: 'escape' } });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('leaves the wide card header as a plain row with the title as the heading', async () => {
    mockScreen.wide = true;
    await renderShell();

    const header = screen.getByTestId('feed-sheet-header');
    expect(header.props.accessibilityActions).toBeUndefined();
    expect(header.props.accessibilityRole).toBeUndefined();
    expect(screen.getByText('Comentaris').props.accessibilityRole).toBe('header');
  });

  it('has the dimmed backdrop only on the narrow sheet, and tapping it closes', async () => {
    mockScreen.wide = false;
    const onClose = await renderShell();
    await fireEvent.press(
      screen.getByTestId('feed-sheet-backdrop', { includeHiddenElements: true }),
    );
    expect(onClose).toHaveBeenCalledTimes(1);

    mockScreen.wide = true;
    await renderShell();
    expect(screen.queryByTestId('feed-sheet-backdrop', { includeHiddenElements: true })).toBeNull();
  });

  it('keeps the plain layout (not adaptive) fading, with the title as heading and a close button', async () => {
    mockMotion.reduced = true;
    const onClose = await renderPlainShell();

    expect(modalAnimation()).toBe('fade');
    expect(screen.queryByTestId('feed-sheet-handle')).toBeNull();
    expect(screen.getByText('Comentaris').props.accessibilityRole).toBe('header');
    await fireEvent.press(screen.getByRole('button', { name: CLOSE }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('hides the close button of the plain layout when asked to', async () => {
    await renderPlainShell({ closeButton: false });

    expect(screen.queryByRole('button', { name: CLOSE })).toBeNull();
  });

  it('lays the narrow sheet out at the bottom of the screen, taller and edge to edge', async () => {
    mockScreen.wide = false;
    await renderShell();

    const sheet = screen.getByTestId('feed-sheet');
    expect(styleOf(sheet).maxHeight).toBe('92%');
    expect(styleOf(sheet).borderTopLeftRadius).toBeDefined();
    expect(styleOf(sheet.parent as never).justifyContent).toBe('flex-end');
    expect(styleOf(sheet.parent as never).padding).toBe(0);
  });

  it('lays the wide card and the plain layout out centred, not at the bottom', async () => {
    mockScreen.wide = true;
    await renderShell();
    const card = screen.getByTestId('feed-sheet');
    expect(styleOf(card).maxHeight).toBe('90%');
    expect(styleOf(card).borderTopLeftRadius).toBeUndefined();
    expect(styleOf(card.parent as never).justifyContent).toBe('center');

    mockScreen.wide = false;
    await renderPlainShell();
    const plain = screen.getAllByTestId('feed-sheet').at(-1) as never;
    expect(styleOf(plain).maxHeight).toBe('90%');
    expect(styleOf((plain as { parent: never }).parent).justifyContent).toBe('center');
  });

  it('centres the title only on the adaptive layout', async () => {
    mockScreen.wide = false;
    await renderShell();
    expect(styleOf(screen.getByText('Comentaris')).textAlign).toBe('center');
  });

  it('does not centre the title on the plain layout', async () => {
    await renderPlainShell();
    expect(styleOf(screen.getByText('Comentaris')).textAlign).toBeUndefined();
  });

  it('adds a spacer before the title only on the wide adaptive card', async () => {
    mockScreen.wide = true;
    await renderShell();
    expect(screen.getByTestId('feed-sheet-header').children).toHaveLength(3);
  });

  it('adds no spacer on the narrow sheet or on the plain layout', async () => {
    mockScreen.wide = false;
    await renderShell();
    expect(screen.getByTestId('feed-sheet-header').children).toHaveLength(1);

    mockScreen.wide = true;
    await renderPlainShell();
    // plain layout: title + close button
    expect(screen.getAllByTestId('feed-sheet-header').at(-1)?.children).toHaveLength(2);
  });

  it('makes the narrow header focusable and keeps the backdrop out of the accessibility tree', async () => {
    mockScreen.wide = false;
    await renderShell();

    expect(screen.getByTestId('feed-sheet-header').props.accessible).toBe(true);
    expect(
      screen.getByTestId('feed-sheet-backdrop', { includeHiddenElements: true }).props.accessible,
    ).toBe(false);
  });
});
