import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import i18n from '../../../shared/i18n';
import { DirectConversationScreen } from './DirectConversationScreen';

const mockPush = jest.fn();
const mockOpenUserCard = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('../../follows/components/UserQuickCardProvider', () => ({
  useUserQuickCard: () => ({ openUserCard: mockOpenUserCard }),
}));
jest.mock('../hooks/useDirectConversation', () => ({
  useDirectConversation: () => ({
    items: [],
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
// The «Repta» button (TG-97) is tested in DirectConversationScreen.minigame.test.tsx.
jest.mock('../../minigame/hooks/useMinigame', () => ({
  useCreateChallenge: () => ({ mutate: jest.fn(), isPending: false }),
}));

const OTHER = '01900000-0000-7000-8000-000000000002';

describe('DirectConversationScreen: the title opens the profile (TG-669 criterion 1)', () => {
  beforeEach(async () => {
    mockPush.mockClear();
    mockOpenUserCard.mockClear();
    await i18n.changeLanguage('ca');
  });

  it('is a link that opens the quick card of the other user (TG-62)', async () => {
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
          blockedByMe={false}
          onBack={jest.fn()}
        />
      </SafeAreaProvider>,
    );

    const link = screen.getByRole('link', { name: 'Laia' });
    expect(link.props.accessibilityHint).toBe('Obre la targeta de Laia');
    await fireEvent.press(link);

    expect(mockOpenUserCard).toHaveBeenCalledWith({ id: OTHER, name: 'Laia' });
    expect(mockPush).not.toHaveBeenCalled();
  });
});
