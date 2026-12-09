/**
 * TG-66 criteri 7 (review de la PR #239): on the device the marker of a wipe still to be done
 * lives in the keychain (expo-secure-store), so it survives a restart of the app.
 */
import * as SecureStore from 'expo-secure-store';

import { clearWipePending, isWipePending, markWipePending } from './wipeMarker';

const KEY = 'perseida.offlineWipePending';

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

describe('wipeMarker (native)', () => {
  it('remembers the pending wipe in the keychain until it is cleared', async () => {
    expect(await isWipePending()).toBe(false);

    await markWipePending();
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith(KEY, '1');
    expect(await isWipePending()).toBe(true);

    await clearWipePending();
    expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith(KEY);
    expect(await isWipePending()).toBe(false);
  });

  it('is not pending when the keychain holds another value', async () => {
    await SecureStore.setItemAsync(KEY, '0');

    expect(await isWipePending()).toBe(false);
  });

  it('lets a keychain failure through, so the caller knows it could not tell', async () => {
    jest.mocked(SecureStore.getItemAsync).mockRejectedValueOnce(new Error('keychain locked'));

    await expect(isWipePending()).rejects.toThrow('keychain locked');
  });
});
