import type { OutboxEntry } from '../../shared/offline/outbox';
import { outgoingOf } from './queuedMessages';

function entry(overrides: Partial<OutboxEntry> = {}): OutboxEntry {
  return {
    id: 1,
    userId: 'u1',
    kind: 'chat.message',
    resourceKey: 'chat:event:e1',
    payload: {
      target: 'chat:event:e1',
      text: '',
      image: { uri: 'file:///lluna.jpg', name: 'lluna.jpg', type: 'image/jpeg' },
    },
    idempotencyKey: 'cid-1',
    clientUpdatedAt: '2026-12-15T21:00:00.000Z',
    status: 'pending',
    errorCode: null,
    attempts: 0,
    createdAt: '2026-12-15T21:00:00.000Z',
    ...overrides,
  };
}

describe('outgoingOf with a photo (TG-949)', () => {
  it('keeps the local address of the photo in the bubble', () => {
    expect(outgoingOf(entry())).toMatchObject({ text: '', image: 'file:///lluna.jpg' });
  });

  it('has no photo when the message has none', () => {
    expect(outgoingOf(entry({ payload: { target: 't', text: 'Hola' } }))?.image).toBeUndefined();
  });

  it.each(['IMAGE_TOO_LARGE', 'INVALID_IMAGE', 'CHAT_IMAGE_NOT_UPLOADED'])(
    'does not offer a retry for %s: sending the same photo again would fail the same',
    (code) => {
      const outgoing = outgoingOf(entry({ status: 'failed', errorCode: code }));

      expect(outgoing?.error).toEqual({ code, retryable: false });
    },
  );

  it('offers a retry when the media of the server was unavailable', () => {
    const outgoing = outgoingOf(entry({ status: 'failed', errorCode: 'MEDIA_UNAVAILABLE' }));

    expect(outgoing?.error).toEqual({ code: 'MEDIA_UNAVAILABLE', retryable: true });
  });
});
