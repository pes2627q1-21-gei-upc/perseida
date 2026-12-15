import { File } from 'expo-file-system';
import { Platform } from 'react-native';

import { api } from '../../../shared/api/client';
import type { components } from '../../../shared/api/schema';
import { AppError } from '../../../shared/errors';
import { withSession } from '../../auth/api/authorized';
import type { ChatImage } from '../chatImage';

export type UploadedChatImage = components['schemas']['ChatImageResponse'];

/**
 * The photo as a form part. A queued message keeps only the address of the photo: on the web
 * that is a blob address the browser can read again; on a phone, Expo's File reads the file.
 */
async function readPhoto(image: ChatImage): Promise<Blob> {
  if (Platform.OS === 'web') return (await fetch(image.uri)).blob();
  return new File(image.uri);
}

/**
 * Uploads the photo of a message (TG-949) and returns its reference, which goes in the frame of
 * the message. On the web the picker gives a File; on a phone Expo's File reads the photo at its
 * URI, so the form carries a Blob part.
 */
export async function uploadChatImage(image: ChatImage): Promise<UploadedChatImage> {
  return withSession(async (headers) => {
    const form = new FormData();
    form.append('image', image.file ?? (await readPhoto(image)));
    const { data, response } = await api.POST('/api/chat/images', {
      // openapi-fetch sends a FormData as it is and lets fetch set the multipart boundary.
      body: form as unknown as { image: string },
      headers,
    });
    if (!data) {
      throw new AppError({
        kind: 'http',
        code: 'INVALID_RESPONSE',
        status: response.status,
        retryable: false,
      });
    }
    return data;
  });
}
