import type { ConversationOverview } from './api/directChat';
import { conversationEntry } from './conversationRow';

const t = (key: string, options?: Record<string, unknown>) =>
  key === 'directChat.list.photo' ? 'Foto' : `${key}${options ? JSON.stringify(options) : ''}`;

function row(overrides: Partial<ConversationOverview>): ConversationOverview {
  return {
    conversation_id: 'c1',
    other_user_id: 'u2',
    other_display_name: 'Pau',
    other_avatar_url: null,
    last_message_preview: '',
    last_message_hidden: false,
    last_message_has_image: true,
    last_message_at: '2026-12-15T21:00:00Z',
    last_message_sender_id: 'u2',
    last_message_moderation_status: 'approved',
    last_message_kind: 'text',
    unread_count: 0,
    blocked_by_me: false,
    created_at: '2026-12-15T20:00:00Z',
    ...overrides,
  } as ConversationOverview;
}

describe('the preview of a conversation with a photo (TG-949)', () => {
  it('says «Foto» when the last message is only a photo', () => {
    expect(conversationEntry(t, row({}), 'me').lastMessage?.preview).toBe('Foto');
  });

  it('keeps the text when the photo has one', () => {
    expect(
      conversationEntry(t, row({ last_message_preview: 'Mira' }), 'me').lastMessage?.preview,
    ).toBe('Mira');
  });
});
