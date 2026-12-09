// TG-792 (PR 4 del xat): what the bubble of a message waiting in the outbox shows. The functions are
// pure: the outbox is the source, and the hook reads it on every change.
import type { OutboxEntry } from '../../shared/offline/outbox';
import { outgoingOf, textOf, UNKNOWN_FAILURE } from './queuedMessages';

const SENT_AT = '2026-12-04T21:30:00.000Z';

function entryOf(overrides: Partial<OutboxEntry> = {}): OutboxEntry {
  return {
    id: 1,
    userId: 'u1',
    kind: 'chat.message',
    resourceKey: 'chat:event:e1',
    payload: { target: 'chat:event:e1', text: 'Hola' },
    idempotencyKey: 'cid-1',
    clientUpdatedAt: SENT_AT,
    status: 'pending',
    errorCode: null,
    attempts: 0,
    createdAt: SENT_AT,
    ...overrides,
  };
}

describe('the bubble of a queued message (TG-792, PR 4)', () => {
  it.each(['pending', 'sending'] as const)(
    'a message %s in the outbox is sending, with its text and its client_message_id',
    (status) => {
      expect(outgoingOf(entryOf({ status }))).toEqual({
        clientMessageId: 'cid-1',
        text: 'Hola',
        status: 'sending',
      });
    },
  );

  it.each(['USER_BLOCKED', 'FORBIDDEN', 'ACCOUNT_SUSPENDED', 'ACCOUNT_DELETED'])(
    'a failed message refused with %s cannot be retried',
    (code) => {
      expect(outgoingOf(entryOf({ status: 'failed', errorCode: code }))).toEqual({
        clientMessageId: 'cid-1',
        text: 'Hola',
        status: 'failed',
        error: { code, retryable: false },
      });
    },
  );

  it.each([
    'CHAT_MESSAGE_REJECTED',
    'CHAT_MESSAGE_TOO_LONG',
    'CHAT_IDEMPOTENCY_CONFLICT',
    'VALIDATION_ERROR',
    'INVALID_RESPONSE',
  ])('a failed message the server rejected (%s) cannot be retried', (code) => {
    expect(outgoingOf(entryOf({ status: 'failed', errorCode: code }))?.error).toEqual({
      code,
      retryable: false,
    });
  });

  it.each([
    'NOT_SUBSCRIBED',
    'RATE_LIMITED',
    'SEND_UNCERTAIN',
    'NETWORK_ERROR',
    'PUBSUB_UNAVAILABLE',
  ])(
    'a failed message that ran out of attempts or needs the room again (%s) can be retried',
    (code) => {
      expect(outgoingOf(entryOf({ status: 'failed', errorCode: code }))?.error).toEqual({
        code,
        retryable: true,
      });
    },
  );

  it('a failed message without code is UNKNOWN_FAILURE, and can be retried', () => {
    expect(outgoingOf(entryOf({ status: 'failed', errorCode: null }))?.error).toEqual({
      code: UNKNOWN_FAILURE,
      retryable: true,
    });
  });

  it('an entry without its client_message_id has no bubble: nothing to retry it by', () => {
    expect(outgoingOf(entryOf({ idempotencyKey: null }))).toBeNull();
  });

  it('textOf reads the text of the message, and is empty when the payload has none', () => {
    expect(textOf(entryOf())).toBe('Hola');
    expect(textOf(entryOf({ payload: { target: 'chat:event:e1' } }))).toBe('');
  });
});
