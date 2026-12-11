import { render, screen } from '@testing-library/react-native';

import { makeMessage, PAU } from '../../../../__mocks__/chat';
import type { ChatMessage } from '../api/chat';
import type { MessageItem, PendingItem } from '../chatItems';
import type { ModerationStatus } from '../../../shared/moderation/moderationStatus';
import { MessageBubble } from './MessageBubble';

// The icons as plain views that say what they are and their weight, so the test can read them.
jest.mock('phosphor-react-native', () => {
  const { createElement } = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  const icon =
    (name: string) =>
    ({ weight }: { weight?: string }) =>
      createElement(View, { testID: `icon-${name}`, weight });
  return {
    ...jest.requireActual('phosphor-react-native'),
    HourglassMedium: icon('HourglassMedium'),
    Eye: icon('Eye'),
    Prohibit: icon('Prohibit'),
  };
});

const SENT_AT = '2026-11-17T10:00:00Z';
const TIME = new Intl.DateTimeFormat('ca', { timeStyle: 'short' }).format(new Date(SENT_AT));
const PENDING = "S'està avaluant";
const IN_REVIEW = 'En revisió';
const REJECTED = 'Rebutjat';
const ONLY_YOU = "Només tu el veus fins que s'aprovi";
const ONLY_YOU_REJECTED = 'Només tu el veus';
const HIDDEN = { includeHiddenElements: true };

function messageItem(status: ModerationStatus, mine: boolean): MessageItem {
  const message = makeMessage(1, {
    sent_at: SENT_AT,
    moderation_status: status,
    ...(mine ? {} : { author: PAU }),
  }) as ChatMessage;
  return { kind: 'message', key: message.id, message, mine, showAuthor: false };
}
function pendingItem(): PendingItem {
  return {
    kind: 'pending',
    key: 'client-1',
    clientMessageId: 'client-1',
    text: 'Hola',
    status: 'sending',
  };
}
const icons = (name: string) => screen.queryAllByTestId(`icon-${name}`, HIDDEN);
const bubble = (key: string) => screen.getByTestId(`chat-message-${key}`);

describe('tg81 MessageBubble: the author sees the moderation status of her message (TG-81)', () => {
  it('tg81 bubble: mine while it is checked says «S’està avaluant» with an hourglass', async () => {
    await render(<MessageBubble item={messageItem('pending', true)} />);

    expect(screen.getByText(PENDING, HIDDEN)).toBeTruthy();
    expect(screen.queryByText(IN_REVIEW, HIDDEN)).toBeNull();
    expect(icons('HourglassMedium')).toHaveLength(1);
    expect(icons('HourglassMedium')[0]?.props.weight).toBe('regular');
    expect(icons('Eye')).toHaveLength(0);
  });

  it('tg81 bubble: mine under review says «En revisió» with an eye', async () => {
    await render(<MessageBubble item={messageItem('in_review', true)} />);

    expect(screen.getByText(IN_REVIEW, HIDDEN)).toBeTruthy();
    expect(screen.queryByText(PENDING, HIDDEN)).toBeNull();
    expect(icons('Eye')).toHaveLength(1);
    expect(icons('Eye')[0]?.props.weight).toBe('regular');
    expect(icons('HourglassMedium')).toHaveLength(0);
  });

  it.each([
    ['pending', PENDING],
    ['in_review', IN_REVIEW],
  ] as const)(
    'tg81 bubble: mine %s is read with its status and that only she sees it',
    async (status, text) => {
      const item = messageItem(status, true);
      await render(<MessageBubble item={item} />);

      expect(bubble(item.key)).toHaveProp(
        'accessibilityLabel',
        `Tu, ${TIME}: Missatge 1. ${text}. ${ONLY_YOU}`,
      );
    },
  );

  it('tg812 bubble: mine rejected says «Rebutjat» with Prohibit and is read as only she sees it', async () => {
    const item = messageItem('rejected', true);
    await render(<MessageBubble item={item} />);

    expect(screen.getByText(REJECTED, HIDDEN)).toBeTruthy();
    expect(icons('Prohibit')).toHaveLength(1);
    expect(icons('HourglassMedium')).toHaveLength(0);
    expect(icons('Eye')).toHaveLength(0);
    expect(bubble(item.key)).toHaveProp(
      'accessibilityLabel',
      `Tu, ${TIME}: Missatge 1. ${REJECTED}. ${ONLY_YOU_REJECTED}`,
    );
  });

  it('tg81 bubble: mine approved shows no status and is read as before', async () => {
    const item = messageItem('approved', true);
    await render(<MessageBubble item={item} />);

    expect(screen.queryByText(PENDING, HIDDEN)).toBeNull();
    expect(screen.queryByText(IN_REVIEW, HIDDEN)).toBeNull();
    expect(icons('HourglassMedium')).toHaveLength(0);
    expect(icons('Eye')).toHaveLength(0);
    expect(bubble(item.key)).toHaveProp('accessibilityLabel', `Tu, ${TIME}: Missatge 1`);
  });

  it.each(['pending', 'in_review'] as const)(
    'tg81 bubble: the message of someone else %s shows no status',
    async (status) => {
      const item = messageItem(status, false);
      await render(<MessageBubble item={item} />);

      expect(screen.queryByText(PENDING, HIDDEN)).toBeNull();
      expect(screen.queryByText(IN_REVIEW, HIDDEN)).toBeNull();
      expect(icons('HourglassMedium')).toHaveLength(0);
      expect(icons('Eye')).toHaveLength(0);
      expect(bubble(item.key)).toHaveProp('accessibilityLabel', `Pau, ${TIME}: Missatge 1`);
    },
  );

  it('tg81 bubble: a message on its way still says «Enviant» and no moderation status', async () => {
    const item = pendingItem();
    await render(<MessageBubble item={item} />);

    expect(screen.getByText('Enviant', HIDDEN)).toBeTruthy();
    expect(screen.queryByText(PENDING, HIDDEN)).toBeNull();
    expect(icons('HourglassMedium')).toHaveLength(0);
    expect(bubble(item.key)).toHaveProp('accessibilityLabel', 'Tu: Hola. Enviant');
  });
});

describe('tg81 MessageBubble: the status is read once, as part of the bubble (TG-81)', () => {
  it.each([
    ['pending', PENDING],
    ['in_review', IN_REVIEW],
  ] as const)(
    'tg81 bubble: mine %s has no other element inside it that reads its status',
    async (status, text) => {
      const item = messageItem(status, true);
      await render(<MessageBubble item={item} />);

      expect(screen.queryAllByLabelText(`${text}. ${ONLY_YOU}`, HIDDEN)).toHaveLength(0);
      expect(screen.queryAllByText(text)).toHaveLength(0);
      // The note itself, like the menu of the bubble: neither an element nor read (iOS, Android).
      const note = screen.getByText(text, HIDDEN).parent;
      expect(note).toHaveProp('accessible', false);
      expect(note).toHaveProp('accessibilityElementsHidden', true);
      expect(note).toHaveProp('importantForAccessibility', 'no-hide-descendants');
      expect(screen.getByLabelText(`Tu, ${TIME}: Missatge 1. ${text}. ${ONLY_YOU}`)).toBe(
        bubble(item.key),
      );
    },
  );
});
