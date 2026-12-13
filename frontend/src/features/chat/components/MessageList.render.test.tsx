import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { makeMessage, PAU } from '../../../../__mocks__/chat';
import type { ChatMessage } from '../api/chat';
import type { MessageItem } from '../chatItems';
import { MessageList } from './MessageList';

function item(n: number, extra: Partial<ChatMessage> = {}): MessageItem {
  const data = { ...(makeMessage(n, { author: PAU }) as ChatMessage), ...extra };
  return { kind: 'message', key: data.id, message: data, mine: false, showAuthor: true };
}

describe('MessageList: a screen draws some messages its own way (TG-97)', () => {
  it('uses what renderMessage gives and leaves the rest as bubbles', async () => {
    const special = item(1, { minigame: { kind: 'challenge', challengeId: 'ch-1' } });
    const plain = item(2);
    await render(
      <MessageList
        items={[plain, special]}
        hasMore={false}
        isFetchingMore={false}
        onLoadOlder={jest.fn()}
        onRetry={jest.fn()}
        renderMessage={(candidate) =>
          candidate.message.minigame ? (
            <Text>{`card ${candidate.message.minigame.challengeId}`}</Text>
          ) : null
        }
      />,
    );

    expect(screen.getByText('card ch-1')).toBeTruthy();
    expect(screen.queryByText(special.message.text)).toBeNull();
    expect(screen.getByText(plain.message.text)).toBeTruthy();
  });
});
