import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { EVENT_ID, makePost } from '../../../../__mocks__/posts';
import { AppError } from '../../../shared/errors';
import { saveTokens } from '../../auth/tokenStorage';
import { getBestPhoto, votePhoto, withdrawPhotoVote } from './posts';

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

function sent(spy: jest.SpyInstance): Request {
  return spy.mock.calls[0][0] as Request;
}

beforeEach(async () => {
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('photo vote API (TG-67)', () => {
  it('votes a photo of the event with the session', async () => {
    const spy = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => new Response(null, { status: 204 }));

    await votePhoto(EVENT_ID, 'post-1');

    const request = sent(spy);
    expect(request.method).toBe('PUT');
    expect(new URL(request.url).pathname).toBe(`/api/events/${EVENT_ID}/photo-vote`);
    expect(request.headers.get('Authorization')).toBe('Bearer access-1');
    expect(await request.json()).toEqual({ post_id: 'post-1' });
  });

  it('withdraws the vote', async () => {
    const spy = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => new Response(null, { status: 204 }));

    await withdrawPhotoVote(EVENT_ID);

    expect(sent(spy).method).toBe('DELETE');
    expect(new URL(sent(spy).url).pathname).toBe(`/api/events/${EVENT_ID}/photo-vote`);
  });

  it('rejects with the code of the server when the vote is refused', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => problemResponse(422, 'PHOTO_VOTE_OWN_POST'));

    const failure = await votePhoto(EVENT_ID, 'post-1').catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ code: 'PHOTO_VOTE_OWN_POST' });
  });

  it('reads the best photo of the event', async () => {
    const best = { post: makePost(1, { image_url: '/media/posts/a.jpg', votes_count: 3 }) };
    const spy = jest.spyOn(globalThis, 'fetch').mockImplementation(async () => jsonResponse(best));

    await expect(getBestPhoto(EVENT_ID)).resolves.toEqual(best);
    expect(new URL(sent(spy).url).pathname).toBe(`/api/events/${EVENT_ID}/best-photo`);
  });

  it('rejects a best photo answer without a body', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(
        async () => new Response(null, { status: 200, headers: { 'Content-Length': '0' } }),
      );

    await expect(getBestPhoto(EVENT_ID)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });
});
