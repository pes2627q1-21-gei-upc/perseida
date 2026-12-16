import * as ImagePicker from 'expo-image-picker';

import type { PostImage } from '../posts/api/posts';

/** Same limit as the API for a chat photo (TG-949); the server stays the real check. */
export const CHAT_IMAGE_MAX_BYTES = 5 * 1024 * 1024;

/** The formats the server takes (JPEG, PNG and WebP). */
const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/** A photo picked to go in a message. `file` only exists on the web. */
export type ChatImage = PostImage;

export type PickedChatImage =
  | { kind: 'picked'; image: ChatImage }
  | { kind: 'canceled' }
  | { kind: 'tooLarge' }
  | { kind: 'unsupported' };

/**
 * Lets the person choose one photo from the gallery (TG-949): no camera, so no camera permission.
 * The server shrinks it and drops its metadata; here it is only checked for format and size, so a
 * refusal is said before anything is queued.
 */
export async function pickChatImage(): Promise<PickedChatImage> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: false,
    // A smaller JPEG to send; the server encodes it again anyway.
    quality: 0.8,
  });
  const asset = result.canceled ? undefined : result.assets[0];
  if (!asset) return { kind: 'canceled' };
  if (asset.mimeType && !ALLOWED_TYPES.has(asset.mimeType)) return { kind: 'unsupported' };
  if ((asset.fileSize ?? 0) > CHAT_IMAGE_MAX_BYTES) return { kind: 'tooLarge' };
  const image: ChatImage = {
    uri: asset.uri,
    name: asset.fileName ?? 'photo.jpg',
    type: asset.mimeType ?? 'image/jpeg',
  };
  // On the web the picker gives the File itself, which is uploaded as it is.
  return { kind: 'picked', image: asset.file ? { ...image, file: asset.file } : image };
}
