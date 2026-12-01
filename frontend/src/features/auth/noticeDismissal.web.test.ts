// See deviceToken.web.test.ts: on the web the secure store is not there and sign-out must not
// depend on it (TG-73).
jest.mock('expo-secure-store', () => {
  const unavailable = () => {
    throw new Error('expo-secure-store is not available on the web');
  };
  return {
    setItemAsync: jest.fn(unavailable),
    getItemAsync: jest.fn(unavailable),
    deleteItemAsync: jest.fn(unavailable),
  };
});

import * as SecureStore from 'expo-secure-store';

import {
  clearNoticeDismissed,
  isNoticeDismissed,
  saveNoticeDismissed,
} from './noticeDismissal.web';

describe('noticeDismissal on the web', () => {
  it('never reports the notice as closed and never touches the secure store', async () => {
    await saveNoticeDismissed();

    await expect(isNoticeDismissed()).resolves.toBe(false);
    await expect(clearNoticeDismissed()).resolves.toBeUndefined();
    expect(SecureStore.getItemAsync).not.toHaveBeenCalled();
    expect(SecureStore.setItemAsync).not.toHaveBeenCalled();
    expect(SecureStore.deleteItemAsync).not.toHaveBeenCalled();
  });
});
