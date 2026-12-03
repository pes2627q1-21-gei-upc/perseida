import { asChatMessage, directEvent } from './directMessages';

const message = {
  id: 'm1',
  conversation_id: 'c1',
  sender_id: 'u1',
  text: '',
  sent_at: '2026-12-03T10:00:00Z',
  hidden: true,
};

describe('direct messages as chat messages (TG-740)', () => {
  it('TG-740 keeps a message hidden by moderation hidden in the chat core', () => {
    expect(asChatMessage(message, 'Bob')).toEqual({
      id: 'm1',
      room_id: 'c1',
      author: { id: 'u1', name: 'Bob' },
      text: '',
      sent_at: '2026-12-03T10:00:00Z',
      hidden: true,
    });
  });

  it('TG-740 reads a live message as never hidden', () => {
    const frame = { id: 'm2', conversation_id: 'c1', sender_id: 'u1', text: 'hola', sent_at: '' };

    expect(directEvent(frame)?.hidden).toBe(false);
  });
});
