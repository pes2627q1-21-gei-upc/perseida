import { render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { withRepeat } from 'react-native-reanimated';

import { makeMessage } from '../../../../__mocks__/chat';
import { colors } from '../../../shared/theme';
import { useScreenReaderEnabled } from '../../../shared/ui/useScreenReaderEnabled';
import type { ChatMessage } from '../api/chat';
import type { MessageItem, PendingItem } from '../chatItems';
import { MessageBubble } from './MessageBubble';

function messageItem(mine: boolean): MessageItem {
  const message = makeMessage(1) as ChatMessage;
  return { kind: 'message', key: message.id, message, mine, showAuthor: false };
}
function pendingItem(status: PendingItem['status']): PendingItem {
  return { kind: 'pending', key: 'client-1', clientMessageId: 'client-1', text: 'Hola', status };
}
// The gradients and the icons as plain views that say what they are, so the test can read them.
jest.mock('../../../shared/ui/useScreenReaderEnabled', () => ({
  useScreenReaderEnabled: jest.fn(() => false),
}));
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('../../../../__mocks__/react-native-reanimated');
  return { __esModule: true, ...actual, withRepeat: jest.fn(actual.withRepeat) };
});
jest.mock('expo-linear-gradient', () => {
  const { createElement } = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  return {
    LinearGradient: ({ colors: stops }: { colors: string[] }) =>
      createElement(View, { testID: 'gradient', stops }),
  };
});
jest.mock('phosphor-react-native', () => {
  const { createElement } = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  const icon = (name: string) => () => createElement(View, { testID: `icon-${name}` });
  return {
    ...jest.requireActual('phosphor-react-native'),
    Warning: icon('Warning'),
    WarningCircle: icon('WarningCircle'),
  };
});

function gradients() {
  return screen
    .queryAllByTestId('gradient', { includeHiddenElements: true })
    .map((gradient) => gradient.props.stops);
}
function icons(name: string) {
  return screen.queryAllByTestId(`icon-${name}`, { includeHiddenElements: true });
}

// What the kind and the state of a bubble change besides its texts (TG-469).
describe('MessageBubble, material (TG-469)', () => {
  const { gel, accentGlow } = colors.dia;
  const veil = () => screen.queryAllByTestId('chat-bubble-veil', { includeHiddenElements: true });

  it('mine is tinted glass with the highlight line of the glass, and no gel', async () => {
    await render(<MessageBubble item={messageItem(true)} />);

    expect(gradients()).toEqual([gel.highlight]);
    expect(veil()).toHaveLength(1);
    expect(StyleSheet.flatten(veil()[0]?.props.style).backgroundColor).toMatch(
      new RegExp(`^${accentGlow}`, 'i'),
    );
  });

  it('mine on its way is plain glass: no veil yet, still the busy dot', async () => {
    await render(<MessageBubble item={pendingItem('sending')} />);

    expect(gradients()).toEqual([gel.highlight]);
    expect(veil()).toHaveLength(0);
    expect(screen.getByTestId('chat-sending-dot', { includeHiddenElements: true })).toBeTruthy();
  });

  it('the others’ is glass with only a highlight line and no veil', async () => {
    const item = messageItem(false);
    await render(<MessageBubble item={item} />);

    // Only the bubble: the round button «Més accions» next to it (TG-80) has its own gel.
    const inBubble = within(screen.getByTestId(`chat-message-${item.key}`))
      .queryAllByTestId('gradient', { includeHiddenElements: true })
      .map((gradient) => gradient.props.stops);
    expect(inBubble).toEqual([gel.highlight]);
    expect(veil()).toHaveLength(0);
  });
});

describe('MessageBubble, state signs (TG-469)', () => {
  it('the pulsing dot of a message on its way is hidden from the screen reader', async () => {
    await render(<MessageBubble item={pendingItem('sending')} />);

    const dot = screen.getByTestId('chat-sending-dot', { includeHiddenElements: true });
    expect(dot.props).toMatchObject({
      accessibilityElementsHidden: true,
      importantForAccessibility: 'no-hide-descendants',
    });
  });

  it.each([
    ['failed', 'WarningCircle', 'Warning'],
    ['uncertain', 'Warning', 'WarningCircle'],
  ] as const)('%s: its own icon, hidden from the screen reader', async (status, shown, other) => {
    await render(<MessageBubble item={pendingItem(status)} onRetry={jest.fn()} />);

    expect(icons(shown)).toHaveLength(1);
    expect(icons(other)).toHaveLength(0);
    const icon = screen.getByTestId('chat-message-problem-icon', { includeHiddenElements: true });
    expect(icon.props).toMatchObject({
      accessibilityElementsHidden: true,
      importantForAccessibility: 'no-hide-descendants',
    });
  });

  it('the reason it did not go is a polite live region (Android reads it by itself)', async () => {
    await render(<MessageBubble item={pendingItem('failed')} onRetry={jest.fn()} />);

    expect(
      screen.getByText("No s'ha pogut enviar el missatge.").props.accessibilityLiveRegion,
    ).toBe('polite');
  });
});

describe('MessageBubble, sending pulse (TG-833)', () => {
  beforeEach(() => jest.mocked(withRepeat).mockClear());

  it('pulses while the message is on its way', async () => {
    jest.mocked(useScreenReaderEnabled).mockReturnValue(false);
    await render(<MessageBubble item={pendingItem('sending')} />);
    expect(withRepeat).toHaveBeenCalled();
  });

  it('does not pulse while a screen reader is on: a loop that never stops makes it lose the focus', async () => {
    jest.mocked(useScreenReaderEnabled).mockReturnValue(true);
    await render(<MessageBubble item={pendingItem('sending')} />);
    expect(withRepeat).not.toHaveBeenCalled();
  });
});
