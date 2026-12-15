// TG-949: the photo of a queued chat message is uploaded when its turn comes, and the frame of the
// message carries the reference the server gave. The reference is kept while the app runs, so a
// frame that fails and is retried does not upload the photo again.
import type { OutboxEntry } from '../../shared/offline/outbox';
import { uploadChatImage } from './api/chatImage';
import type { ChatImage } from './chatImage';

/** The reference and the address of a photo already uploaded, by the key of its message. */
const uploaded = new Map<string, { image: string; image_url: string }>();

/** The photo a queued message carries, as its payload keeps it. */
export function photoOf(entry: OutboxEntry): ChatImage | undefined {
  const { image } = entry.payload;
  return typeof image === 'object' && image !== null ? (image as ChatImage) : undefined;
}

/**
 * The reference of the photo of a queued message, uploading it the first time; undefined when the
 * message has none. A failed upload rejects with the error of the API, so the outbox retries it or
 * gives up by its code.
 */
export async function uploadedPhotoOf(
  entry: OutboxEntry,
): Promise<{ image: string; image_url: string } | undefined> {
  const photo = photoOf(entry);
  if (!photo) return undefined;
  const key = entry.idempotencyKey ?? `${entry.id}`;
  const known = uploaded.get(key);
  if (known) return known;
  const reference = await uploadChatImage(photo);
  uploaded.set(key, reference);
  return reference;
}

/** The message is out: its reference is not needed any more. */
export function forgetPhoto(entry: OutboxEntry): void {
  uploaded.delete(entry.idempotencyKey ?? `${entry.id}`);
}
