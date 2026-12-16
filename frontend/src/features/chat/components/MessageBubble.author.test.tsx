import { fireEvent, render, screen, within } from '@testing-library/react-native';

import { makeMessage, PAU } from '../../../../__mocks__/chat';
import type { ChatMessage } from '../api/chat';
import type { MessageItem } from '../chatItems';
import { MessageBubble } from './MessageBubble';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
const mockOpenUserCard = jest.fn();
jest.mock('../../follows/components/UserQuickCardProvider', () => ({
  useUserQuickCard: () => ({ openUserCard: mockOpenUserCard }),
}));

const SENT_AT = '2026-11-17T10:00:00Z';

function item(overrides: Partial<MessageItem> = {}): MessageItem {
  const message = makeMessage(2, { author: PAU, sent_at: SENT_AT }) as ChatMessage;
  return { kind: 'message', key: message.id, message, mine: false, showAuthor: true, ...overrides };
}

beforeEach(() => {
  mockPush.mockClear();
  mockOpenUserCard.mockClear();
});

describe('MessageBubble: the author is a link to their profile (TG-669 criterion 1)', () => {
  it('opens the quick card of the author from their name (TG-62)', async () => {
    await render(<MessageBubble item={item()} />);

    await fireEvent.press(screen.getByRole('button', { name: 'Pau' }));

    expect(mockOpenUserCard).toHaveBeenCalledWith({ id: PAU.id, name: 'Pau' }, expect.anything());
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('keeps the link out of the bubble, which stays one element read as «author, time: text»', async () => {
    const shown = item();

    await render(<MessageBubble item={shown} />);

    const bubble = screen.getByTestId(`chat-message-${shown.key}`);
    expect(within(bubble).queryByRole('button', { name: 'Pau' })).toBeNull();
    expect(bubble.props.accessibilityLabel).toMatch(/^Pau, .+: Missatge 2$/);
  });

  it('links an author with no name under the generic one', async () => {
    const message = makeMessage(3, {
      author: { id: PAU.id, name: null },
      sent_at: SENT_AT,
    }) as ChatMessage;

    await render(<MessageBubble item={item({ message })} />);

    expect(screen.getByRole('button', { name: 'Una usuària de Perseida' })).toBeOnTheScreen();
  });

  it('has no link inside a run of the same author: the name shows once', async () => {
    await render(<MessageBubble item={item({ showAuthor: false })} />);

    expect(screen.queryByRole('button', { name: 'Pau' })).toBeNull();
  });

  it('has no link on my own message: it is not the profile of someone else', async () => {
    await render(<MessageBubble item={item({ mine: true, showAuthor: false })} />);

    expect(screen.queryByRole('button', { name: 'Pau' })).toBeNull();
  });
});
