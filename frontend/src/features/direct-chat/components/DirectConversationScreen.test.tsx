import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { DeviceEventEmitter, Dimensions, Platform } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { setConnection, UPDATED_AT, updatedAtText } from '../../../../__mocks__/updatedAt';
import { AppError } from '../../../shared/errors';
import { DirectConversationScreen } from './DirectConversationScreen';

const mockLive = jest.fn();
const mockTyping = jest.fn();
const mockBlock = jest.fn();
const mockUnblock = jest.fn();
const mockReload = jest.fn();
const mockSend = jest.fn();
const mockBack = jest.fn();
jest.mock('../hooks/useDirectConversation', () => ({ useDirectConversation: () => mockLive() }));
jest.mock('../hooks/useDirectTyping', () => ({ useDirectTyping: () => mockTyping() }));
jest.mock('../hooks/useDirectChat', () => ({
  useBlockUser: () => ({ mutateAsync: mockBlock, isPending: false }),
  useUnblockUser: () => ({ mutateAsync: mockUnblock, isPending: false }),
}));
// The «Repta» button (TG-97) is tested in DirectConversationScreen.minigame.test.tsx.
jest.mock('../../minigame/hooks/useMinigame', () => ({
  useCreateChallenge: () => ({ mutate: jest.fn(), isPending: false }),
}));

const CONVERSATION = '01900000-0000-7000-8000-000000000003';
const OTHER = '01900000-0000-7000-8000-000000000002';
const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

async function renderScreen(blockedByMe = false) {
  await render(
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <DirectConversationScreen
        conversationId={CONVERSATION}
        otherUser={{ id: OTHER, displayName: 'Laia' }}
        blockedByMe={blockedByMe}
        onBack={mockBack}
      />
    </SafeAreaProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockLive.mockReturnValue({
    items: [],
    isLoading: false,
    error: null,
    status: 'open',
    send: mockSend,
    reload: mockReload,
    hasMore: false,
    isFetchingMore: false,
    loadOlder: jest.fn(),
    retry: jest.fn(),
    discard: jest.fn(),
    reconnect: jest.fn(),
  });
  mockTyping.mockReturnValue({ isTyping: false, setTyping: jest.fn() });
  mockBlock.mockResolvedValue(undefined);
  mockUnblock.mockResolvedValue(undefined);
});

describe('DirectConversationScreen (TG-65 criteria 9, 12, 15, 16)', () => {
  it('announces loading to the screen reader', async () => {
    mockLive.mockReturnValue({ ...mockLive(), isLoading: true });
    await renderScreen();
    expect(screen.getByLabelText(/carregant/i)).toBeOnTheScreen();
  });

  it('shows the empty state and an accessible message field', async () => {
    await renderScreen();
    expect(screen.getByText(/encara no hi ha missatges/i)).toBeOnTheScreen();
    expect(screen.getByLabelText('Escriu un missatge')).toBeOnTheScreen();
  });

  it('announces a retryable history error and retries on request', async () => {
    const error = new AppError({
      kind: 'http',
      code: 'DATABASE_UNAVAILABLE',
      status: 503,
      retryable: true,
    });
    mockLive.mockReturnValue({ ...mockLive(), error });
    await renderScreen();
    expect(screen.getByRole('alert')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: /torna-ho a provar/i }));
    expect(mockReload).toHaveBeenCalled();
  });

  it('sends text using the shared message composer', async () => {
    await renderScreen();
    await fireEvent.changeText(screen.getByLabelText('Escriu un missatge'), 'Hola');
    await fireEvent.press(screen.getByRole('button', { name: /envia/i }));
    expect(mockSend).toHaveBeenCalledWith('Hola');
  });

  it('blocks the other participant without removing previous history', async () => {
    mockLive.mockReturnValue({
      ...mockLive(),
      items: [
        {
          kind: 'message',
          key: 'm1',
          message: {
            id: 'm1',
            room_id: CONVERSATION,
            author: { id: OTHER, name: 'Laia' },
            text: 'Hola anterior',
            sent_at: '2026-11-22T12:00:00Z',
          },
          mine: false,
          showAuthor: true,
        },
      ],
    });
    await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: /bloqueja/i }));
    await waitFor(() => expect(mockBlock).toHaveBeenCalledWith(OTHER));
    expect(screen.getByText('Hola anterior')).toBeOnTheScreen();
  });

  it('offers unblock for an already blocked participant', async () => {
    await renderScreen(true);
    await fireEvent.press(screen.getByRole('button', { name: /desbloqueja/i }));
    await waitFor(() => expect(mockUnblock).toHaveBeenCalledWith(OTHER));
  });

  it('indicates typing with accessible text', async () => {
    mockTyping.mockReturnValue({ isTyping: true, setTyping: jest.fn() });
    await renderScreen();
    expect(screen.getByText(/laia.*escrivint/i)).toBeOnTheScreen();
  });
});

describe('TG-65 direct conversation safety and recovery', () => {
  it('hides the composer when history fails', async () => {
    mockLive.mockReturnValue({
      ...mockLive(),
      error: new AppError({
        kind: 'http',
        code: 'DATABASE_UNAVAILABLE',
        status: 503,
        retryable: true,
      }),
    });
    await renderScreen();
    expect(screen.getByRole('alert')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Escriu un missatge')).toBeNull();
  });

  // TG-792 (D2): the composer queues the message without connection; it shows as sending and goes
  // out when the connection is back.
  it.each(['connecting', 'reconnecting', 'closed'] as const)(
    'lets the person queue a message while %s (TG-792, D2)',
    async (status) => {
      mockLive.mockReturnValue({ ...mockLive(), status });
      await renderScreen();
      await fireEvent.changeText(screen.getByLabelText('Escriu un missatge'), 'Hola');
      expect(screen.getByRole('button', { name: /envia/i })).toBeEnabled();
      await fireEvent.press(screen.getByRole('button', { name: /envia/i }));
      expect(mockSend).toHaveBeenCalledWith('Hola');
    },
  );

  // TG-792 (WCAG 4.1.3): the reconnection is announced politely, as in the room of an event.
  it('announces the reconnection politely while reconnecting', async () => {
    mockLive.mockReturnValue({ ...mockLive(), status: 'reconnecting' });
    await renderScreen();
    expect(screen.getByText('Reconnectant…')).toHaveProp('accessibilityLiveRegion', 'polite');
  });

  it('shows no reconnection notice once the connection is back (review de la PR #250)', async () => {
    mockLive.mockReturnValue({ ...mockLive(), status: 'open' });
    await renderScreen();
    expect(screen.queryByText('Reconnectant…')).toBeNull();
  });

  // WCAG 4.1.3 (review de la PR #250): a closed connection says, as a live region, that what is
  // queued will not go out until the person reconnects.
  it('says in a polite live region that there is no connection when it is closed', async () => {
    mockLive.mockReturnValue({ ...mockLive(), status: 'closed' });
    await renderScreen();
    expect(screen.getByText('No hi ha connexió amb el xat.')).toHaveProp(
      'accessibilityLiveRegion',
      'polite',
    );
  });

  it('shows no closed-connection text while the connection is open', async () => {
    mockLive.mockReturnValue({ ...mockLive(), status: 'open' });
    await renderScreen();
    expect(screen.queryByText('No hi ha connexió amb el xat.')).toBeNull();
  });

  it('offers reconnection when the live session is closed', async () => {
    const reconnect = jest.fn();
    mockLive.mockReturnValue({ ...mockLive(), status: 'closed', reconnect });
    await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: /connecta/i }));
    expect(reconnect).toHaveBeenCalledTimes(1);
  });

  it('announces a failed block and clears the failure when a retry succeeds', async () => {
    mockBlock
      .mockRejectedValueOnce(
        new AppError({ kind: 'http', code: 'DATABASE_UNAVAILABLE', status: 503, retryable: true }),
      )
      .mockResolvedValueOnce(undefined);
    await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: /bloqueja/i }));
    expect(await screen.findByRole('alert')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: /bloqueja/i }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(mockBlock).toHaveBeenCalledTimes(2);
  });
});

describe('Direct conversation: updated on (TG-66 #793, PR 5b)', () => {
  afterEach(async () => {
    await setConnection(true);
  });

  it('says offline when the history on screen was read', async () => {
    mockLive.mockReturnValue({ ...mockLive(), dataUpdatedAt: UPDATED_AT });
    await setConnection(false);

    await renderScreen();

    expect(screen.getByText(updatedAtText())).toBeOnTheScreen();
  });
});

describe('DirectConversationScreen: Android keyboard', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('pads its bottom by what the keyboard covers of the window', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    jest.spyOn(Dimensions, 'get').mockReturnValue({
      width: 411,
      height: 918,
      scale: 2.625,
      fontScale: 1,
    });
    await renderScreen();
    expect(screen.getByTestId('direct-conversation-keyboard')).toHaveStyle({ paddingBottom: 0 });

    await act(async () => {
      DeviceEventEmitter.emit('keyboardDidShow', {
        endCoordinates: { height: 336, screenX: 0, screenY: 558, width: 411 },
      });
    });
    expect(screen.getByTestId('direct-conversation-keyboard')).toHaveStyle({ paddingBottom: 360 });

    await act(async () => {
      DeviceEventEmitter.emit('keyboardDidHide', {
        endCoordinates: { height: 0, screenX: 0, screenY: 918, width: 411 },
      });
    });
    expect(screen.getByTestId('direct-conversation-keyboard')).toHaveStyle({ paddingBottom: 0 });
  });
});
