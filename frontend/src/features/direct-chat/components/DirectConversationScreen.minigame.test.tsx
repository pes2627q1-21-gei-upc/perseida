import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { makeMessage, PAU } from '../../../../__mocks__/chat';
import i18n from '../../../shared/i18n';
import { AppError } from '../../../shared/errors';
import type { ChatMessage } from '../../chat/api/chat';
import type { ChatListItem } from '../../chat/chatItems';
import { DirectConversationScreen } from './DirectConversationScreen';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));

const mockItems: { current: ChatListItem[] } = { current: [] };
jest.mock('../hooks/useDirectConversation', () => ({
  useDirectConversation: () => ({
    items: mockItems.current,
    isLoading: false,
    error: null,
    status: 'open',
    send: jest.fn(),
    reload: jest.fn(),
    hasMore: false,
    isFetchingMore: false,
    loadOlder: jest.fn(),
    retry: jest.fn(),
    discard: jest.fn(),
    reconnect: jest.fn(),
  }),
}));
jest.mock('../hooks/useDirectTyping', () => ({
  useDirectTyping: () => ({ isTyping: false, setTyping: jest.fn() }),
}));
jest.mock('../hooks/useDirectChat', () => ({
  useBlockUser: () => ({ mutateAsync: jest.fn(), isPending: false }),
  useUnblockUser: () => ({ mutateAsync: jest.fn(), isPending: false }),
}));

type Callbacks = {
  onSuccess?: (value: { id: string }) => void;
  onError?: (error: AppError) => void;
};
const mockMutate = jest.fn<void, [string, Callbacks]>();
const mockChallenge: { current: unknown } = { current: undefined };
jest.mock('../../minigame/hooks/useMinigame', () => ({
  useCreateChallenge: () => ({ mutate: mockMutate, isPending: false }),
  useChallenge: () => ({ data: mockChallenge.current }),
}));

const OTHER = '01900000-0000-7000-8000-000000000002';
const ME = '01900000-0000-7000-8000-000000000001';

function minigameItem(kind: 'challenge' | 'result', mine: boolean): ChatListItem {
  const message = {
    ...(makeMessage(1, { author: PAU }) as ChatMessage),
    text: 'Text del servidor',
    minigame: { kind, challengeId: 'ch-1' },
  };
  return { kind: 'message', key: message.id, message, mine, showAuthor: !mine };
}

async function renderScreen(blockedByMe = false) {
  await render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <DirectConversationScreen
        conversationId="c-1"
        otherUser={{ id: OTHER, displayName: 'Laia' }}
        blockedByMe={blockedByMe}
        onBack={jest.fn()}
      />
    </SafeAreaProvider>,
  );
}

beforeEach(async () => {
  mockPush.mockClear();
  mockMutate.mockReset();
  mockItems.current = [];
  mockChallenge.current = undefined;
  await i18n.changeLanguage('ca');
});

describe('DirectConversationScreen: minigame (TG-97)', () => {
  it('challenges the other user and opens the game', async () => {
    mockMutate.mockImplementation((_, { onSuccess }) => onSuccess?.({ id: 'ch-9' }));
    await renderScreen();

    const button = screen.getByRole('button', { name: 'Repta' });
    expect(button.props.accessibilityHint).toBe("Repta Laia a 10 preguntes d'astronomia");
    await fireEvent.press(button);

    expect(mockMutate).toHaveBeenCalledWith(OTHER, expect.anything());
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/minigame/[challengeId]',
      params: { challengeId: 'ch-9', name: 'Laia' },
    });
  });

  it('says why a challenge could not be sent', async () => {
    mockMutate.mockImplementation((_, { onError }) =>
      onError?.(
        new AppError({
          kind: 'http',
          code: 'MINIGAME_NO_CONVERSATION',
          status: 422,
          retryable: false,
        }),
      ),
    );
    await renderScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Repta' }));

    expect(screen.getByText('Només pots reptar algú amb qui tinguis una conversa.')).toBeTruthy();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('offers no challenge to a user I have blocked', async () => {
    await renderScreen(true);

    expect(screen.queryByRole('button', { name: 'Repta' })).toBeNull();
  });

  it('draws a minigame message as a card from my side, which opens the challenge', async () => {
    mockItems.current = [minigameItem('challenge', false)];
    await renderScreen();

    expect(screen.getByText("Laia t'ha reptat al minijoc d'astronomia.")).toBeTruthy();
    expect(screen.queryByText('Text del servidor')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: /^Obre el repte/ }));

    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/minigame/[challengeId]',
      params: { challengeId: 'ch-1', name: 'Laia' },
    });
  });

  it('draws the result as a card that opens it', async () => {
    mockItems.current = [minigameItem('result', true)];
    await renderScreen();

    expect(screen.getByRole('button', { name: /^Mira el resultat/ })).toBeTruthy();
  });

  it('shows the winner and the scores on the result card (criterion 3)', async () => {
    mockChallenge.current = {
      id: 'ch-1',
      challenger_id: OTHER,
      opponent_id: ME,
      status: 'complete',
      result: {
        challenger_score: 5,
        opponent_score: 7,
        winner_id: ME,
        challenger_untimed: false,
        opponent_untimed: false,
      },
    };
    mockItems.current = [minigameItem('result', false)];
    await renderScreen();

    expect(screen.getByText('Has guanyat!')).toBeTruthy();
    expect(screen.getByText('Tu 7 de 10 · Laia 5 de 10')).toBeTruthy();
  });
});
