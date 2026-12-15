// TG-792 (PR 4 del xat): what the bubble of a message waiting in the outbox shows. The outbox is the
// source of the chat's pending messages: the hook reads it on every change, and these functions turn
// each entry into the bubble.
import type { OutboxEntry } from '../../shared/offline/outbox';
import type { OutgoingMessage } from './chatItems';

/** The code of a failure the engine has no code for (it was not an AppError). */
export const UNKNOWN_FAILURE = 'INTERNAL_ERROR';

/**
 * The codes a retry cannot fix: the person is blocked, out of the room or the server refused the
 * message for what it says. The outbox keeps the code of a failure, not the status of its answer,
 * so the bubble decides whether it offers a retry from this list (see the question to the person).
 */
const PERMANENT_CODES = new Set([
  'ACCOUNT_DELETED',
  'ACCOUNT_SUSPENDED',
  'CHAT_IDEMPOTENCY_CONFLICT',
  'CHAT_IMAGE_NOT_UPLOADED',
  'CHAT_MESSAGE_TOO_LONG',
  'FORBIDDEN',
  'IMAGE_TOO_LARGE',
  'INVALID_IMAGE',
  'INVALID_RESPONSE',
  'USER_BLOCKED',
  'VALIDATION_ERROR',
]);

/** The text the person wrote, as the payload keeps it. */
export function textOf(entry: OutboxEntry): string {
  const { text } = entry.payload;
  return typeof text === 'string' ? text : '';
}

/** The local address of the photo a queued message carries (TG-949), if it has one. */
export function imageOf(entry: OutboxEntry): string | undefined {
  const { image } = entry.payload;
  const uri = (image as { uri?: unknown } | null | undefined)?.uri;
  return typeof uri === 'string' ? uri : undefined;
}

/**
 * The bubble of a queued message of the person: `sending` while it waits or goes out, and `failed`
 * with its code once the outbox gives up. Null when it has no client_message_id to retry it by.
 */
export function outgoingOf(entry: OutboxEntry): OutgoingMessage | null {
  if (entry.idempotencyKey === null) return null;
  const clientMessageId = entry.idempotencyKey;
  const text = textOf(entry);
  const image = imageOf(entry);
  const photo = image === undefined ? {} : { image };
  if (entry.status !== 'failed') return { clientMessageId, text, ...photo, status: 'sending' };
  const code = entry.errorCode ?? UNKNOWN_FAILURE;
  return {
    clientMessageId,
    text,
    ...photo,
    status: 'failed',
    error: { code, retryable: !PERMANENT_CODES.has(code) },
  };
}
