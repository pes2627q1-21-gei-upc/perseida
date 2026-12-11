import { api } from '../../../shared/api/client';
import type { components } from '../../../shared/api/schema';
import { AppError } from '../../../shared/errors';
import { authHeaders } from '../../auth/authHeaders';
import type { PostImage } from '../../posts/api/posts';

export type Story = components['schemas']['StoryResponse'];

function invalidResponse(status: number): AppError {
  // 2xx without a body: treat as an unusable response, not as a crash.
  return new AppError({ kind: 'http', code: 'INVALID_RESPONSE', status, retryable: false });
}

/** The 24-hour photos of an event that can be seen now, newest first (TG-68 criterion 4). */
export async function listEventStories(eventId: string): Promise<Story[]> {
  const { data, response } = await api.GET('/api/events/{event_id}/stories', {
    params: { path: { event_id: eventId } },
    headers: await authHeaders(),
  });
  if (!data) throw invalidResponse(response.status);
  return data.stories;
}

/** Publishes a photo that lasts 24 hours: a multipart form with the image and nothing else. */
export async function createStory(eventId: string, image: PostImage): Promise<Story> {
  const form = new FormData();
  // On the web the picker gives a File; on a phone React Native reads the file at `uri`.
  const part = image.file ?? { uri: image.uri, name: image.name, type: image.type };
  form.append('image', part as Blob);
  const { data, response } = await api.POST('/api/events/{event_id}/stories', {
    params: { path: { event_id: eventId } },
    // openapi-fetch sends a FormData as it is and lets fetch set the multipart boundary.
    body: form as unknown as { image: string },
    headers: await authHeaders(),
  });
  if (!data) throw invalidResponse(response.status);
  return data;
}

export async function deleteStory(storyId: string): Promise<void> {
  await api.DELETE('/api/stories/{story_id}', {
    params: { path: { story_id: storyId } },
    headers: await authHeaders(),
  });
}
