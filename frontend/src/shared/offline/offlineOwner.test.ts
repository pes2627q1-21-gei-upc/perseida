/**
 * TG-66 criteri 7 (review de la PR #271): the person the offline data belongs to is remembered in
 * the keychain, so that signing in again as the same person keeps the queue not yet sent.
 */
import * as SecureStore from 'expo-secure-store';

import { clearOfflineOwner, getOfflineOwner, saveOfflineOwner } from './offlineOwner';

const KEY = 'perseida.offlineOwner';

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

describe('offlineOwner (native)', () => {
  it('remembers the owner in the keychain until it is cleared', async () => {
    expect(await getOfflineOwner()).toBeNull();

    await saveOfflineOwner('sub-1');
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith(KEY, 'sub-1');
    expect(await getOfflineOwner()).toBe('sub-1');

    await clearOfflineOwner();
    expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith(KEY);
    expect(await getOfflineOwner()).toBeNull();
  });

  it('lets a keychain failure through, so the caller knows it could not tell', async () => {
    jest.mocked(SecureStore.getItemAsync).mockRejectedValueOnce(new Error('keychain locked'));

    await expect(getOfflineOwner()).rejects.toThrow('keychain locked');
  });
});
