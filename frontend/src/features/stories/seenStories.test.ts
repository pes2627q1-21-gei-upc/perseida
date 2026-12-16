import * as SecureStore from 'expo-secure-store';

import { getSeenStories, markStorySeen } from './seenStories';

// SecureStore is native: an in-memory store stands in for the device keychain.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
  };
});

// Each test uses its own person, so nothing is left over from the one before.
afterEach(() => {
  jest.restoreAllMocks();
});

describe('seen stories on this device', () => {
  it('has seen none at first', async () => {
    expect(await getSeenStories('user-new')).toEqual([]);
  });

  it('remembers the stories seen, each one once', async () => {
    expect(await markStorySeen('user-a', 's1')).toEqual(['s1']);
    expect(await markStorySeen('user-a', 's2')).toEqual(['s1', 's2']);
    expect(await markStorySeen('user-a', 's1')).toEqual(['s2', 's1']);

    expect(await getSeenStories('user-a')).toEqual(['s2', 's1']);
  });

  it('keeps what each person has seen apart', async () => {
    await markStorySeen('user-b', 's1');

    expect(await getSeenStories('user-c')).toEqual([]);
    expect(SecureStore.setItemAsync).toHaveBeenLastCalledWith('perseida.seenStories.user-b', 's1');
  });

  it('forgets the oldest ones, so the value stays small', async () => {
    for (let n = 1; n <= 51; n += 1) await markStorySeen('user-d', `s${n}`);

    const seen = await getSeenStories('user-d');

    expect(seen).toHaveLength(50);
    expect(seen[0]).toBe('s2');
    expect(seen[49]).toBe('s51');
  });

  it('does not fail when the device cannot read or save', async () => {
    jest.spyOn(SecureStore, 'getItemAsync').mockRejectedValue(new Error('locked'));
    jest.spyOn(SecureStore, 'setItemAsync').mockRejectedValue(new Error('locked'));

    await expect(getSeenStories('user-e')).resolves.toEqual([]);
    // It still counts as seen while the app is open.
    await expect(markStorySeen('user-e', 's1')).resolves.toEqual(['s1']);
  });
});
