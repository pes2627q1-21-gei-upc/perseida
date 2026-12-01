import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { DirectConversationScreen } from './DirectConversationScreen';

const mockLive = jest.fn();
jest.mock('../hooks/useDirectConversation', () => ({ useDirectConversation: () => mockLive() }));
jest.mock('../hooks/useDirectTyping', () => ({
  useDirectTyping: () => ({ isTyping: false, setTyping: jest.fn() }),
}));
jest.mock('../hooks/useDirectChat', () => ({
  useBlockUser: () => ({ mutateAsync: jest.fn(), isPending: false }),
  useUnblockUser: () => ({ mutateAsync: jest.fn(), isPending: false }),
}));
// The call to the API of reports has its own tests: here it is the boundary.
const mockCreateReport = jest.fn();
jest.mock('../../reports/api/reports', () => ({
  createReport: (...args: unknown[]) => mockCreateReport(...args),
}));

const CONVERSATION = '01900000-0000-7000-8000-000000000003';
const OTHER = '01900000-0000-7000-8000-000000000002';
const ME = '01900000-0000-7000-8000-000000000001';
const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

function message(id: string, authorId: string, text: string, mine: boolean) {
  return {
    kind: 'message',
    key: id,
    mine,
    showAuthor: !mine,
    message: {
      id,
      room_id: CONVERSATION,
      author: { id: authorId, name: mine ? 'Jo' : 'Laia' },
      text,
      sent_at: '2026-11-22T12:00:00Z',
    },
  };
}

const theirs = message('01900000-0000-7000-8000-0000000000d1', OTHER, 'Hola de Laia', false);
const mine = message('01900000-0000-7000-8000-0000000000d2', ME, 'Hola meu', true);
const pending = {
  kind: 'pending',
  key: 'client-1',
  clientMessageId: 'client-1',
  text: 'Encara no enviat',
  status: 'failed',
};

let client: QueryClient;

async function renderScreen(items: unknown[]) {
  mockLive.mockReturnValue({
    items,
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
  });
  await render(
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <QueryClientProvider client={client}>
        <DirectConversationScreen
          conversationId={CONVERSATION}
          otherUser={{ id: OTHER, displayName: 'Laia' }}
          blockedByMe={false}
          onBack={jest.fn()}
        />
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
}

beforeEach(() => {
  client = new QueryClient();
  mockCreateReport.mockReset();
  mockCreateReport.mockResolvedValue({});
});

afterEach(() => client.clear());

describe('DirectConversationScreen, report (TG-80 criteris 1 i 3)', () => {
  it('reports a message of the other person as a direct message, with its id', async () => {
    await renderScreen([theirs]);

    await fireEvent.press(
      screen.getByRole('button', { name: 'Més accions', includeHiddenElements: true }),
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Denunciar' }));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Assetjament' }));
    await fireEvent.press(
      within(screen.getByTestId('confirm-dialog')).getByRole('button', { name: 'Denunciar' }),
    );

    await waitFor(() => expect(mockCreateReport).toHaveBeenCalledTimes(1));
    expect(mockCreateReport.mock.calls[0]?.[0]).toMatchObject({
      contentType: 'direct_message',
      contentId: theirs.message.id,
      reason: 'harassment',
    });
  });

  it('reports it also by holding the message down', async () => {
    await renderScreen([theirs]);

    await fireEvent(screen.getByTestId(`chat-message-${theirs.key}`), 'longPress');
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Brossa' }));
    await fireEvent.press(
      within(screen.getByTestId('confirm-dialog')).getByRole('button', { name: 'Denunciar' }),
    );

    await waitFor(() => expect(mockCreateReport).toHaveBeenCalledTimes(1));
    expect(mockCreateReport.mock.calls[0]?.[0]).toMatchObject({
      contentType: 'direct_message',
      contentId: theirs.message.id,
    });
  });

  it('offers nothing on my own messages or on one that is not sent yet', async () => {
    await renderScreen([pending, mine]);

    expect(screen.getByText('Hola meu')).toBeOnTheScreen();
    expect(screen.getByText('Encara no enviat')).toBeOnTheScreen();
    expect(
      screen.queryByRole('button', { name: 'Més accions', includeHiddenElements: true }),
    ).toBeNull();
  });

  it('puts the button only on the messages of the other person when the conversation has both', async () => {
    await renderScreen([mine, theirs]);

    expect(
      screen.getAllByRole('button', { name: 'Més accions', includeHiddenElements: true }),
    ).toHaveLength(1);
  });
});
