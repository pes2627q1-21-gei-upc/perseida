import { clearTokens, saveTokens } from '../../auth/tokenStorage';
import { recordAchievementShare } from './recordAchievementShare';

// TG-862: a shared fita is told to the server, so it counts for the sharing fites.

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

beforeEach(async () => {
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
});

afterEach(async () => {
  await clearTokens();
  jest.restoreAllMocks();
});

describe('recordAchievementShare (TG-862)', () => {
  it('sends POST /api/users/me/achievements/{code}/shares with the session', async () => {
    const spy = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => new Response(null, { status: 204 }));

    await recordAchievementShare('lluna_plena');

    const request = spy.mock.calls[0][0] as Request;
    expect(request.method).toBe('POST');
    expect(new URL(request.url).pathname).toBe('/api/users/me/achievements/lluna_plena/shares');
    expect(request.headers.get('authorization')).toBe('Bearer access-1');
  });
});
