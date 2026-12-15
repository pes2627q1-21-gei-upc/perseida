// TG-792 (PR 4 del xat): the executor of `chat.message`, registered outside React like the quiz and
// the events. The message goes out as a frame of its room; the server answers with its id and the
// time, and the engine removes the entry once it has the ack.
import { AppError, isAppError } from '../../shared/errors';
import { type OutboxEntry, registerExecutor } from '../../shared/offline/outbox';
import { getSocketState, send as sendFrame } from '../../shared/realtime/socketClient';
import { ackedStatus } from '../../shared/moderation/moderationStatus';
import { achievementKeys } from '../achievements/hooks/useMyAchievements';
import { chatKeys } from './keys';
import { forgetPhoto, uploadedPhotoOf } from './photoUpload';

/** How many attempts a retryable failure gets before the message is failed (TG-792). */
const MAX_ATTEMPTS = 3;
const NOT_SUBSCRIBED = 'NOT_SUBSCRIBED';

/** The ack of `message`: the id and the time the server stored it, both strings (TG-792). */
interface MessageAck {
  id: string;
  sent_at: string;
  /** Where its moderation stands, if the server says (TG-81). */
  moderation_status?: unknown;
}

function isMessageAck(payload: unknown): payload is MessageAck {
  const ack = payload as Partial<MessageAck> | undefined;
  return typeof ack?.id === 'string' && typeof ack.sent_at === 'string';
}

/** A NOT_SUBSCRIBED is not retried as it is; its status and correlation id are kept (TG-792). */
function notSubscribed(error: AppError): AppError {
  return new AppError({
    kind: error.kind,
    code: NOT_SUBSCRIBED,
    status: error.status,
    correlationId: error.correlationId,
    retryable: false,
  });
}

/**
 * Registers the executor of `chat.message`. It only sends on an open socket (canSend); a server
 * NOT_SUBSCRIBED is not retried as it is: the room has to be joined again first. The same
 * client_message_id (the entry's idempotency key) goes on every attempt, so the server does not
 * store the message twice.
 */
export function registerChatExecutors(): void {
  registerExecutor('chat.message', {
    maxAttempts: MAX_ATTEMPTS,
    canSend: () => getSocketState().status === 'open',
    send: async (entry: OutboxEntry) => {
      const { target, text } = entry.payload as { target: string; text: string };
      // A photo is uploaded first (once); a failed upload stops here with its own code (TG-949).
      const photo = await uploadedPhotoOf(entry);
      // One attempt on the socket: the outbox decides the retries (TG-792, D1).
      const frame = await sendFrame(
        {
          type: 'message',
          room: target,
          payload: {
            text,
            ...(photo && { image: photo.image }),
            client_message_id: entry.idempotencyKey,
          },
        },
        { attempts: 1 },
      ).catch((error: unknown) => {
        throw isAppError(error) && error.code === NOT_SUBSCRIBED ? notSubscribed(error) : error;
      });
      if (!isMessageAck(frame.payload)) {
        throw new AppError({ kind: 'http', code: 'INVALID_RESPONSE', retryable: false });
      }
      // A new message waits for its verdict; a retry of a stored one may already have one (TG-81).
      forgetPhoto(entry);
      return {
        id: frame.payload.id,
        sent_at: frame.payload.sent_at,
        moderation_status: ackedStatus(frame.payload.moderation_status),
        ...(photo && { image_url: photo.image_url }),
      };
    },
    // The room gets the message by its id; the list of chats, with its last message, is read
    // again, and so are the achievements, which count it (TG-865, TG-862).
    invalidates: () => [chatKeys.rooms, achievementKeys.mine()],
  });
}
