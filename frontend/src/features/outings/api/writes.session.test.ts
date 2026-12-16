/**
 * TG-66 (review de la PR #240): a write sent from the outbox may find the access token expired.
 * The session is renewed and the write goes out again.
 */
import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { myOuting } from '../../../../__mocks__/outings';
import { createPost, deletePost, updatePost } from '../../posts/api/posts';
import { _resetActiveRefreshPromise } from '../../auth/api/refreshToken';
import { saveTokens } from '../../auth/tokenStorage';
import { createOuting, deleteOuting, updateOuting } from './outings';

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

const RENEWED = {
  access_token: 'access-2',
  refresh_token: 'refresh-2',
  token_type: 'bearer',
  expires_in: 900,
};

const draft = {
  title: 'Perseides',
  description: '',
  starts_at: '2099-08-12T20:00:00Z',
  ends_at: '2099-08-13T02:00:00Z',
  location: { latitude: 42.05, longitude: 0.73 },
};

beforeEach(async () => {
  _resetActiveRefreshPromise();
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
});

afterEach(() => jest.restoreAllMocks());

describe('writes with an expired access token (TG-66)', () => {
  it.each<[string, () => Promise<unknown>]>([
    ['createOuting', () => createOuting(draft)],
    ['updateOuting', () => updateOuting('o1', { title: 'Nou' })],
    ['deleteOuting', () => deleteOuting('o1')],
    ['createPost', () => createPost('e1', 'Hola')],
    ['updatePost', () => updatePost('p1', 'Hola')],
    ['deletePost', () => deletePost('p1')],
  ])('%s renews the session and sends it again', async (_name, write) => {
    const tokens: (string | null)[] = [];
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const request = input as Request;
      if (request.url.endsWith('/api/auth/refresh')) return jsonResponse(RENEWED);
      tokens.push(request.headers.get('Authorization'));
      return tokens.length === 1 ? problemResponse(401, 'INVALID_SESSION') : jsonResponse(myOuting);
    });

    await write();

    expect(tokens).toEqual(['Bearer access-1', 'Bearer access-2']);
  });
});
