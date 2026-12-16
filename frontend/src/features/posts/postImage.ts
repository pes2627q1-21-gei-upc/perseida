import * as ImagePicker from 'expo-image-picker';

import { config } from '../../shared/config';
import type { PostImage } from './api/posts';

/** Same limit as the API (TG-96); the server stays the real check. */
export const POST_IMAGE_MAX_BYTES = 5 * 1024 * 1024;

const MEDIA_PREFIX = '/media/';

/**
 * The address of the image of a post. The API gives a path on its own origin
 * (`/media/posts/<uuid>.jpg`); anything else is never loaded.
 */
export function mediaUrl(path: string | null): string | undefined {
  if (!path?.startsWith(MEDIA_PREFIX)) return undefined;
  return `${config.apiBaseUrl}${path}`;
}

export type PickedImage =
  { kind: 'picked'; image: PostImage } | { kind: 'canceled' } | { kind: 'tooLarge' };

/**
 * Lets the person choose one photo from the gallery (TG-96): no camera, so no camera
 * permission. The server shrinks it and drops its metadata; here it is only checked for size.
 */
export async function pickPostImage(): Promise<PickedImage> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: false,
    // A smaller JPEG to send; the server encodes it again anyway.
    quality: 0.8,
  });
  const asset = result.canceled ? undefined : result.assets[0];
  if (!asset) return { kind: 'canceled' };
  if ((asset.fileSize ?? 0) > POST_IMAGE_MAX_BYTES) return { kind: 'tooLarge' };
  const image: PostImage = {
    uri: asset.uri,
    name: asset.fileName ?? 'photo.jpg',
    type: asset.mimeType ?? 'image/jpeg',
  };
  // On the web the picker gives the File itself, which is uploaded as it is.
  return { kind: 'picked', image: asset.file ? { ...image, file: asset.file } : image };
}
