import { render, screen } from '@testing-library/react-native';

import { makeMessage } from '../../../../__mocks__/chat';
import type { ChatMessage } from '../api/chat';
import type { MessageItem } from '../chatItems';
import { MessageBubble } from './MessageBubble';

const SENT_AT = '2026-11-17T10:00:00Z';
const TIME = new Intl.DateTimeFormat('ca', { timeStyle: 'short' }).format(new Date(SENT_AT));
const HIDDEN = 'Missatge ocultat per moderació';

function hiddenItem(): MessageItem {
  const message = makeMessage(1, { sent_at: SENT_AT, text: '', hidden: true }) as ChatMessage;
  return { kind: 'message', key: message.id, message, mine: false, showAuthor: false };
}

describe('MessageBubble, a message hidden by moderation (TG-740)', () => {
  it('TG-740 says the message was hidden, in its place and to the screen reader', async () => {
    const item = hiddenItem();
    await render(<MessageBubble item={item} />);

    expect(screen.getByText(HIDDEN)).toBeOnTheScreen();
    expect(screen.getByTestId(`chat-message-${item.key}`)).toHaveProp(
      'accessibilityLabel',
      `Laia, ${TIME}: ${HIDDEN}`,
    );
  });

  it('TG-740 cannot be reported again', async () => {
    await render(<MessageBubble item={hiddenItem()} />);

    expect(
      screen.queryByRole('button', { name: 'Més accions', includeHiddenElements: true }),
    ).toBeNull();
  });
});
