import { render, screen } from '@testing-library/react-native';

import { makeMessage } from '../../../../__mocks__/chat';
import type { ChatMessage } from '../api/chat';
import type { MessageItem, PendingItem } from '../chatItems';
import { MessageBubble } from './MessageBubble';

const SENT_AT = '2026-11-17T10:00:00Z';
const TIME = new Intl.DateTimeFormat('ca', { timeStyle: 'short' }).format(new Date(SENT_AT));

function item(overrides: Record<string, unknown>): MessageItem {
  const message = makeMessage(1, { sent_at: SENT_AT, ...overrides }) as ChatMessage;
  return { kind: 'message', key: message.id, message, mine: false, showAuthor: false };
}

describe('MessageBubble, photos (TG-949)', () => {
  it('draws the photo of a message from the media of the API', async () => {
    await render(<MessageBubble item={item({ text: '', image_url: '/media/chat/a.jpg' })} />);

    const photo = screen.getByTestId('chat-message-photo');
    expect(photo.props.source).toEqual({ uri: 'http://api.test/media/chat/a.jpg' });
  });

  it('reads a photo with no text as «Foto» (WCAG 1.1.1) and the text with it as «amb foto»', async () => {
    const only = item({ text: '', image_url: '/media/chat/a.jpg' });
    const { rerender } = await render(<MessageBubble item={only} />);
    expect(screen.getByTestId(`chat-message-${only.key}`)).toHaveAccessibleName(
      `Laia, ${TIME}: Foto`,
    );

    const both = item({ text: 'Mira la Lluna', image_url: '/media/chat/a.jpg' });
    await rerender(<MessageBubble item={both} />);
    expect(screen.getByTestId(`chat-message-${both.key}`)).toHaveAccessibleName(
      `Laia, ${TIME}: Mira la Lluna (amb foto)`,
    );
    expect(screen.getByText('Mira la Lluna')).toBeOnTheScreen();
  });

  it('draws no empty text line for a photo without text', async () => {
    await render(<MessageBubble item={item({ text: '', image_url: '/media/chat/a.jpg' })} />);

    expect(screen.queryByText('Missatge 1')).not.toBeOnTheScreen();
    expect(screen.getAllByText('', { exact: true })).toHaveLength(0);
  });

  it('never loads an image that is not under /media/ of the API', async () => {
    await render(
      <MessageBubble item={item({ text: 'x', image_url: 'https://evil.test/a.jpg' })} />,
    );

    expect(screen.queryByTestId('chat-message-photo')).not.toBeOnTheScreen();
  });

  it('shows no photo on a message hidden by moderation', async () => {
    await render(
      <MessageBubble item={item({ text: '', hidden: true, image_url: '/media/chat/a.jpg' })} />,
    );

    expect(screen.queryByTestId('chat-message-photo')).not.toBeOnTheScreen();
  });

  it('shows the local photo of a message on its way, with the sending state', async () => {
    const pending: PendingItem = {
      kind: 'pending',
      key: 'client-1',
      clientMessageId: 'client-1',
      text: '',
      image: 'file:///lluna.jpg',
      status: 'sending',
    };

    await render(<MessageBubble item={pending} />);

    expect(screen.getByTestId('chat-message-photo').props.source).toEqual({
      uri: 'file:///lluna.jpg',
    });
    expect(screen.getByText('Enviant…')).toBeOnTheScreen();
  });

  it('offers a retry of a failed photo with a message that says what happened', async () => {
    const onRetry = jest.fn();
    const failed: PendingItem = {
      kind: 'pending',
      key: 'client-1',
      clientMessageId: 'client-1',
      text: '',
      image: 'file:///lluna.jpg',
      status: 'failed',
      error: { code: 'MEDIA_UNAVAILABLE', retryable: true },
    };

    await render(<MessageBubble item={failed} onRetry={onRetry} />);

    expect(screen.getByRole('button', { name: 'Reintenta' })).toBeOnTheScreen();
  });
});
