import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import { makeMessage } from '../../../../__mocks__/chat';
import type { ChatMessage } from '../api/chat';
import type { MessageItem, PendingItem } from '../chatItems';
import { MessageBubble } from './MessageBubble';

// The call to the API has its own tests: here it is the boundary.
const mockCreateReport = jest.fn();
jest.mock('../../reports/api/reports', () => ({
  createReport: (...args: unknown[]) => mockCreateReport(...args),
}));

const SENT_AT = '2026-11-17T10:00:00Z';
let client: QueryClient;

function messageItem(overrides: Partial<MessageItem> = {}): MessageItem {
  const message = makeMessage(1, { sent_at: SENT_AT }) as ChatMessage;
  return { kind: 'message', key: message.id, message, mine: false, showAuthor: true, ...overrides };
}

function pendingItem(status: PendingItem['status']): PendingItem {
  return {
    kind: 'pending',
    key: 'client-1',
    clientMessageId: 'client-1',
    text: 'Hola a tothom',
    status,
  };
}

async function renderBubble(
  item: MessageItem | PendingItem,
  props: Partial<React.ComponentProps<typeof MessageBubble>> = {},
) {
  await render(
    <QueryClientProvider client={client}>
      <MessageBubble item={item} onRetry={jest.fn()} onDiscard={jest.fn()} {...props} />
    </QueryClientProvider>,
  );
}

function bubble(item: MessageItem | PendingItem) {
  return screen.getByTestId(`chat-message-${item.key}`);
}

/** The button is hidden from the screen reader (the action «report» says it), but it is there to touch. */
function moreActions() {
  return screen.getByRole('button', { name: 'Més accions', includeHiddenElements: true });
}

async function sendReport(reason = 'Brossa') {
  await fireEvent.press(screen.getByRole('checkbox', { name: reason }));
  await fireEvent.press(
    within(screen.getByTestId('confirm-dialog')).getByRole('button', { name: 'Denunciar' }),
  );
}

beforeEach(() => {
  client = new QueryClient();
  mockCreateReport.mockReset();
  mockCreateReport.mockResolvedValue({});
});

afterEach(() => client.clear());

describe('MessageBubble, report a message of the room (TG-80 criteri 1)', () => {
  it('offers «Més accions» next to the message of someone else and reports it as a chat message', async () => {
    const item = messageItem();
    await renderBubble(item);

    await fireEvent.press(moreActions());
    await fireEvent.press(screen.getByRole('button', { name: 'Denunciar' }));
    await sendReport('Assetjament');

    await waitFor(() => expect(mockCreateReport).toHaveBeenCalledTimes(1));
    expect(mockCreateReport.mock.calls[0]?.[0]).toMatchObject({
      contentType: 'chat_message',
      contentId: item.message.id,
      reason: 'harassment',
    });
  });

  it('reports it as a direct message when the room is a conversation between two people', async () => {
    const item = messageItem();
    await renderBubble(item, { reportType: 'direct_message' });

    await fireEvent.press(moreActions());
    await fireEvent.press(screen.getByRole('button', { name: 'Denunciar' }));
    await sendReport();

    await waitFor(() => expect(mockCreateReport).toHaveBeenCalledTimes(1));
    expect(mockCreateReport.mock.calls[0]?.[0]).toMatchObject({
      contentType: 'direct_message',
      contentId: item.message.id,
    });
  });

  it('keeps the bubble as one element read as «author, time: text» (WCAG 1.3.1)', async () => {
    const item = messageItem();
    await renderBubble(item);

    expect(within(bubble(item)).queryByRole('button')).toBeNull();
    expect(bubble(item)).toHaveAccessibleName(/^Laia, .*: Missatge 1$/);
  });

  it('opens the dialog by holding the message down (long press)', async () => {
    const item = messageItem();
    await renderBubble(item);

    await fireEvent(bubble(item), 'longPress');

    expect(screen.getByRole('header', { name: 'Denuncia aquest contingut' })).toBeOnTheScreen();
    await sendReport();
    await waitFor(() => expect(mockCreateReport).toHaveBeenCalledTimes(1));
    expect(mockCreateReport.mock.calls[0]?.[0]).toMatchObject({
      contentType: 'chat_message',
      contentId: item.message.id,
    });
  });

  it('gives a screen reader the custom action «Denunciar» (name report) that opens the dialog', async () => {
    const item = messageItem();
    await renderBubble(item);

    expect(bubble(item).props.accessibilityActions).toEqual([
      { name: 'report', label: 'Denunciar' },
    ]);
    await fireEvent(bubble(item), 'accessibilityAction', { nativeEvent: { actionName: 'report' } });

    expect(screen.getByRole('header', { name: 'Denuncia aquest contingut' })).toBeOnTheScreen();
  });

  it('ignores any other accessibility action', async () => {
    const item = messageItem();
    await renderBubble(item);

    await fireEvent(bubble(item), 'accessibilityAction', {
      nativeEvent: { actionName: 'activate' },
    });

    expect(screen.queryByTestId('confirm-dialog')).toBeNull();
  });
});

describe('MessageBubble, where there is nothing to report (TG-80 criteri 3)', () => {
  it('offers nothing on my own message of the history', async () => {
    const item = messageItem({ mine: true });
    await renderBubble(item);

    expect(
      screen.queryByRole('button', { name: 'Més accions', includeHiddenElements: true }),
    ).toBeNull();
    expect(bubble(item).props.accessibilityActions).toBeUndefined();
    await fireEvent(bubble(item), 'longPress');
    expect(screen.queryByTestId('confirm-dialog')).toBeNull();
  });

  it.each(['sending', 'failed', 'uncertain'] as const)(
    'offers nothing on a message %s: it has no id on the server yet',
    async (status) => {
      const item = pendingItem(status);
      await renderBubble(item);

      expect(
        screen.queryByRole('button', { name: 'Més accions', includeHiddenElements: true }),
      ).toBeNull();
      expect(bubble(item).props.accessibilityActions).toBeUndefined();
      await fireEvent(bubble(item), 'longPress');
      expect(screen.queryByTestId('confirm-dialog')).toBeNull();
    },
  );

  it.each(['failed', 'uncertain'] as const)(
    'a message %s keeps only its own buttons, so the menu does not overlap them',
    async (status) => {
      await renderBubble(pendingItem(status));

      const names = screen.getAllByRole('button').map((button) => button.props.accessibilityLabel);
      expect(names).toEqual(status === 'failed' ? ['Reintenta', 'Descarta'] : ['Reintenta']);
    },
  );
});

describe('MessageBubble, one way to report for the screen reader (TG-80 criteri 1, a11y)', () => {
  it('hides the button «Més accions» from the screen reader: the action «report» already covers it', async () => {
    await renderBubble(messageItem());

    // Without the hidden elements the button is not in the accessibility tree...
    expect(screen.queryByRole('button', { name: 'Més accions' })).toBeNull();
    // ...but it is on the screen, for whoever touches it.
    expect(moreActions()).toBeOnTheScreen();
  });

  it('still opens the menu when touched, and says the report was sent in the accessibility tree', async () => {
    const item = messageItem();
    await renderBubble(item);

    await fireEvent.press(moreActions());
    await fireEvent.press(screen.getByRole('button', { name: 'Denunciar' }));
    await sendReport();

    expect(await screen.findByText('Denúncia enviada. Gràcies.')).toBeOnTheScreen();
  });

  it('keeps the custom action «report» of the bubble for the screen reader', async () => {
    const item = messageItem();
    await renderBubble(item);

    expect(bubble(item).props.accessibilityActions).toEqual([
      { name: 'report', label: 'Denunciar' },
    ]);
  });
});

describe('MessageBubble, only a reportable message is pressable (TG-80 criteri 3)', () => {
  /** A Pressable puts the responder handlers (touch feedback) on its host view; a View has none. */
  function isPressable(item: MessageItem | PendingItem) {
    return bubble(item).props.onStartShouldSetResponder !== undefined;
  }

  it('is pressable on a message of someone else the server already has', async () => {
    const item = messageItem();
    await renderBubble(item);

    expect(isPressable(item)).toBe(true);
  });

  it('is a plain view on my own message of the history', async () => {
    const item = messageItem({ mine: true });
    await renderBubble(item);

    expect(isPressable(item)).toBe(false);
    expect(bubble(item).props.onLongPress).toBeUndefined();
    expect(bubble(item).props.accessibilityActions).toBeUndefined();
  });

  it.each(['sending', 'failed', 'uncertain'] as const)(
    'is a plain view on a message %s',
    async (status) => {
      const item = pendingItem(status);
      await renderBubble(item);

      expect(isPressable(item)).toBe(false);
      expect(bubble(item).props.onLongPress).toBeUndefined();
      expect(bubble(item).props.accessibilityActions).toBeUndefined();
    },
  );
});
