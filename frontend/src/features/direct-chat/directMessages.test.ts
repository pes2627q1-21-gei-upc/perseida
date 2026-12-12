import { asChatMessage, directEvent } from './directMessages';

const message = {
  id: 'm1',
  conversation_id: 'c1',
  sender_id: 'u1',
  text: '',
  sent_at: '2026-12-03T10:00:00Z',
  hidden: true,
  kind: 'text' as const,
  moderation_status: 'approved' as const,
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
      moderation_status: 'approved',
    });
  });

  it('TG-97 marks a minigame message with its kind and challenge, for the card', () => {
    const challenge = {
      ...message,
      hidden: false,
      kind: 'minigame_challenge' as const,
      minigame_challenge_id: 'ch1',
    };
    const result = { ...challenge, kind: 'minigame_result' as const };

    expect(asChatMessage(challenge).minigame).toEqual({ kind: 'challenge', challengeId: 'ch1' });
    expect(asChatMessage(result).minigame).toEqual({ kind: 'result', challengeId: 'ch1' });
  });

  it('TG-97 leaves a text message without a minigame mark', () => {
    expect(asChatMessage({ ...message, minigame_challenge_id: null })).not.toHaveProperty(
      'minigame',
    );
  });

  it('TG-740 reads a live message as never hidden', () => {
    const frame = { id: 'm2', conversation_id: 'c1', sender_id: 'u1', text: 'hola', sent_at: '' };

    expect(directEvent(frame)?.hidden).toBe(false);
  });

  it('TG-97 keeps the kind and the challenge of a live minigame message', () => {
    const frame = {
      id: 'm3',
      conversation_id: 'c1',
      sender_id: 'u1',
      text: 'Repte',
      sent_at: '',
      kind: 'minigame_challenge',
      minigame_challenge_id: 'ch1',
    };

    expect(directEvent(frame)).toMatchObject({
      kind: 'minigame_challenge',
      minigame_challenge_id: 'ch1',
    });
  });

  it('TG-97 reads a frame without a kind, or with an unknown one, as a text message', () => {
    const base = { id: 'm4', conversation_id: 'c1', sender_id: 'u1', text: 'hola', sent_at: '' };

    expect(directEvent(base)).toMatchObject({ kind: 'text', minigame_challenge_id: null });
    expect(directEvent({ ...base, kind: 'poll', minigame_challenge_id: 'ch1' })).toMatchObject({
      kind: 'text',
      minigame_challenge_id: null,
    });
    expect(directEvent({ ...base, kind: 'minigame_result' })).toMatchObject({
      kind: 'text',
      minigame_challenge_id: null,
    });
  });

  it('TG-81 reads a live message as approved by moderation', () => {
    const frame = { id: 'm2', conversation_id: 'c1', sender_id: 'u1', text: 'hola', sent_at: '' };

    const live = directEvent(frame);

    expect(live).toBeDefined();
    expect(live?.moderation_status).toBe('approved');
  });

  it.each(['pending', 'in_review', 'approved'] as const)(
    'TG-81 keeps the moderation status %s in the chat core',
    (status) => {
      const chat = asChatMessage({ ...message, moderation_status: status }, 'Bob');

      expect(chat.moderation_status).toBe(status);
    },
  );
});
