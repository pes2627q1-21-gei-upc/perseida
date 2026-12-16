import { initialOf as sharedInitialOf } from '../../shared/ui/initialOf';
import type { ConversationOverview } from './api/directChat';
import {
  conversationEntry,
  initialOf,
  previewKind,
  previewText,
  type Translate,
} from './conversationRow';

describe('previewText of a last message hidden by moderation (TG-740)', () => {
  const t = (key: string, options?: Record<string, unknown>) =>
    options ? `${key} ${JSON.stringify(options)}` : key;
  const sentAt = '2026-11-19T12:00:00Z';

  it('TG-740 says it was hidden instead of its text', () => {
    expect(previewText(t, { preview: '', sentAt, fromMe: false, hidden: true })).toBe(
      'chat.message.hidden',
    );
  });

  it('TG-740 keeps «Tu:» when the hidden message was mine', () => {
    expect(previewText(t, { preview: '', sentAt, fromMe: true, hidden: true })).toBe(
      'directChat.you {"text":"chat.message.hidden"}',
    );
  });
});

describe('initialOf (TG-65)', () => {
  it('is the one of shared/ui, not a copy (TG-62)', () => {
    expect(initialOf).toBe(sharedInitialOf);
  });

  it('is the first letter of the name, in capitals', () => {
    expect(initialOf('laia')).toBe('L');
    expect(initialOf('  àlex Soler ')).toBe('À');
  });

  it('keeps an emoji, made of several code units, whole', () => {
    expect(initialOf('🌙 Lluna')).toBe('🌙');
  });

  it('is «?» when the name is empty', () => {
    expect(initialOf('')).toBe('?');
    expect(initialOf('   ')).toBe('?');
  });
});

describe('previewKind (TG-65)', () => {
  it('is «none» without a last message', () => {
    expect(previewKind(undefined)).toBe('none');
  });

  it('is «mine» when the last message is mine, «theirs» otherwise', () => {
    const sentAt = '2026-11-19T12:00:00Z';
    expect(previewKind({ preview: 'Hola', sentAt, fromMe: true })).toBe('mine');
    expect(previewKind({ preview: 'Hola', sentAt, fromMe: false })).toBe('theirs');
  });
});

describe('conversationEntry (TG-865)', () => {
  const translate: Translate = (key) => `<${key}>`;
  const overview: ConversationOverview = {
    conversation_id: 'c-1',
    other_user_id: 'laia',
    other_display_name: 'Laia',
    other_avatar_url: 'https://example.test/laia.png',
    last_message_preview: 'Hola',
    last_message_at: '2026-11-22T12:00:00Z',
    last_message_sender_id: 'laia',
    last_message_hidden: false,
    last_message_has_image: false,
    last_message_moderation_status: 'approved',
    last_message_kind: 'text',
    unread_count: 2,
    blocked_by_me: true,
    created_at: '2026-11-22T11:00:00Z',
  };
  const entryOf = (overrides: Partial<ConversationOverview> = {}) =>
    conversationEntry(translate, { ...overview, ...overrides }, 'me');

  it('adapts what the API sends to the row', () => {
    expect(entryOf()).toEqual({
      kind: 'direct',
      id: 'c-1',
      startsAt: '2026-11-22T11:00:00Z',
      otherUser: { id: 'laia', displayName: 'Laia', avatarUrl: 'https://example.test/laia.png' },
      lastMessage: {
        preview: 'Hola',
        sentAt: '2026-11-22T12:00:00Z',
        fromMe: false,
        hidden: false,
      },
      unreadCount: 2,
      blockedByMe: true,
    });
  });

  it('has a generic name for who has none, and no avatar that is not https', () => {
    expect(
      entryOf({ other_display_name: null, other_avatar_url: 'http://x.test/a' }).otherUser,
    ).toEqual({ id: 'laia', displayName: '<directChat.list.unknownUser>' });
    expect(entryOf({ other_avatar_url: null }).otherUser).not.toHaveProperty('avatarUrl');
  });

  it('knows my own message', () => {
    expect(entryOf({ last_message_sender_id: 'me' }).lastMessage?.fromMe).toBe(true);
  });

  it('has no last message while nobody has written', () => {
    expect(
      entryOf({ last_message_preview: null, last_message_at: null, last_message_sender_id: null }),
    ).not.toHaveProperty('lastMessage');
  });

  // TG-97: the message is stored in the language of whoever receives it.
  it.each([
    ['minigame_challenge', '<directChat.list.minigameChallenge>'],
    ['minigame_result', '<directChat.list.minigameResult>'],
  ] as const)('writes the preview of a %s in the language of the app', (kind, text) => {
    expect(entryOf({ last_message_kind: kind }).lastMessage?.preview).toBe(text);
  });

  it('TG-740 keeps that moderation hid the last message', () => {
    expect(
      entryOf({ last_message_preview: '', last_message_hidden: true }).lastMessage,
    ).toMatchObject({ preview: '', hidden: true });
  });
});
