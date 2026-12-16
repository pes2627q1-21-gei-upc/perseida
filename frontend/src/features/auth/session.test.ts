import { QueryClient } from '@tanstack/react-query';
import { queryClient } from '../../shared/api/queryClient';
import { clearSession } from './session';
import * as SecureStore from 'expo-secure-store';
import { getTokens, saveTokens } from './tokenStorage';
import { wipeOfflineDb } from '../../shared/offline/db';

// The offline database (TG-66) has its own tests: here only that the session clears it.
jest.mock('../../shared/offline/db', () => ({
  wipeOfflineDb: jest.fn(async () => undefined),
}));

// SecureStore is native: mock store stands in for device keychain
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

describe('clearSession helper (#232)', () => {
  beforeEach(async () => {
    queryClient.clear();
    await saveTokens({ accessToken: 'test-acc', refreshToken: 'test-ref' });
    queryClient.setQueryData(['test-query'], { data: 'sample' });
  });

  afterEach(async () => {
    await clearSession();
    jest.clearAllMocks();
  });

  it('TG-43 Criteri 7: wipes tokens from secure store and purges query cache', async () => {
    expect(await getTokens()).not.toBeNull();
    expect(queryClient.getQueryData(['test-query'])).toEqual({ data: 'sample' });

    await clearSession();

    expect(await getTokens()).toBeNull();
    expect(queryClient.getQueryData(['test-query'])).toBeUndefined();
  });

  it('TG-43 Criteri 7: purges a custom query client if provided', async () => {
    const customQc = new QueryClient();
    customQc.setQueryData(['custom-key'], { value: 123 });

    await clearSession(customQc);

    expect(customQc.getQueryData(['custom-key'])).toBeUndefined();
  });

  it('TG-73: forgets that the notifications notice was closed, so the next person sees it', async () => {
    await SecureStore.setItemAsync('perseida.notificationsNoticeDismissed', '1');

    await clearSession();

    expect(await SecureStore.getItemAsync('perseida.notificationsNoticeDismissed')).toBeNull();
  });
  it('TG-73: the push markers failing to clear never keep the session alive', async () => {
    const real = jest.mocked(SecureStore.deleteItemAsync).getMockImplementation();
    jest.mocked(SecureStore.deleteItemAsync).mockImplementation(async (key: string) => {
      if (key === 'perseida.deviceToken' || key === 'perseida.notificationsNoticeDismissed') {
        throw new Error('secure store unavailable');
      }
      return real?.(key);
    });

    await expect(clearSession()).resolves.toBeUndefined();

    expect(await getTokens()).toBeNull();
    expect(queryClient.getQueryData(['test-query'])).toBeUndefined();
  });

  it('TG-66 Criteri 7: wipes the offline database (outbox and query cache) of the device', async () => {
    await clearSession();

    expect(wipeOfflineDb).toHaveBeenCalledTimes(1);
  });

  it('TG-66 Criteri 7: failing to wipe the offline database never keeps the session alive', async () => {
    jest.mocked(wipeOfflineDb).mockRejectedValueOnce(new Error('sqlite unavailable'));

    await expect(clearSession()).resolves.toBeUndefined();

    expect(await getTokens()).toBeNull();
    expect(queryClient.getQueryData(['test-query'])).toBeUndefined();
  });

  it('TG-66 Criteri 7 (review PR #239): a wipe that never resolves never blocks the logout', async () => {
    jest.useFakeTimers();
    try {
      jest.mocked(wipeOfflineDb).mockReturnValueOnce(new Promise<void>(() => undefined));
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

      const done = clearSession();
      await jest.advanceTimersByTimeAsync(10_000);
      await expect(done).resolves.toBeUndefined();

      expect(await getTokens()).toBeNull();
      expect(queryClient.getQueryData(['test-query'])).toBeUndefined();
      expect(warn).toHaveBeenCalledWith('[offline] OFFLINE_WIPE_TIMEOUT', expect.any(String));
      warn.mockRestore();
    } finally {
      jest.useRealTimers();
    }
  });

  it('TG-66 Criteri 7 (review PR #239): a wipe that fails leaves a trace with a stable code', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    jest.mocked(wipeOfflineDb).mockRejectedValueOnce(new Error('sqlite unavailable'));

    await clearSession();

    expect(warn).toHaveBeenCalledWith('[offline] OFFLINE_WIPE_FAILED', 'sqlite unavailable');
    warn.mockRestore();
  });
});
