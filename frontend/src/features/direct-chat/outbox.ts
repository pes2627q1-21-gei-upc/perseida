// TG-792 (PR 4 del xat): the executor of `dm.message`, registered outside React. The message goes out
// as `dm.send` on the private channel; the server answers with its id and the time.
import { AppError } from '../../shared/errors';
import { type OutboxEntry, registerExecutor } from '../../shared/offline/outbox';
import { getSocketState, send as sendFrame } from '../../shared/realtime/socketClient';
import { ackedStatus } from '../../shared/moderation/moderationStatus';
import { directChatKeys } from './keys';
import { forgetPhoto, uploadedPhotoOf } from '../chat/photoUpload';
import { achievementKeys } from '../achievements/hooks/useMyAchievements';

/** How many attempts a retryable failure gets before the message is failed (TG-792). */
const MAX_ATTEMPTS = 3;

/** The ack of `dm.send`: its id and the time the server stored it, both strings. */
interface DmAck {
  id: string;
  sent_at: string;
  /** Where its moderation stands, if the server says (TG-81). */
  moderation_status?: unknown;
}

function isDmAck(payload: unknown): payload is DmAck {
  const ack = payload as Partial<DmAck> | undefined;
  return typeof ack?.id === 'string' && typeof ack.sent_at === 'string';
}

/**
 * Registers the executor of `dm.message`. It only sends on an open socket (canSend). The same
 * client_message_id (the entry's idempotency key) goes on every attempt, so the server does not
 * store the message twice. An ack without id or sent_at is not a valid answer: it is not retried.
 */
export function registerDirectChatExecutors(): void {
  registerExecutor('dm.message', {
    maxAttempts: MAX_ATTEMPTS,
    canSend: () => getSocketState().status === 'open',
    send: async (entry: OutboxEntry) => {
      // The resource of a dm is its conversation: the entry is kept under it (TG-792).
      if (entry.resourceKey === null) {
        throw new AppError({ kind: 'http', code: 'INTERNAL_ERROR', retryable: false });
      }
      const { text } = entry.payload as { text: string };
      // A photo is uploaded first (once); a failed upload stops here with its own code (TG-949).
      const photo = await uploadedPhotoOf(entry);
      // One attempt on the socket: the outbox decides the retries (TG-792, D1).
      const frame = await sendFrame(
        {
          type: 'dm.send',
          payload: {
            conversation_id: entry.resourceKey,
            text,
            ...(photo && { image: photo.image }),
            client_message_id: entry.idempotencyKey,
          },
        },
        { attempts: 1 },
      );
      if (!isDmAck(frame.payload)) {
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
    // The conversations carry the last message and its time: they are read again.
    // The achievements count the message too (TG-862).
    invalidates: () => [directChatKeys.conversations, achievementKeys.mine()],
  });
}
