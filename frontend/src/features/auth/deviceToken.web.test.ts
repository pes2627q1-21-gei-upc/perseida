// On the web (the admin panel) expo-secure-store does not exist: every call would throw. The web
// variants must never reach it, so signing out cannot fail because of the push markers (TG-73).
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
  clearRegisteredDeviceToken,
  getRegisteredDeviceToken,
  saveRegisteredDeviceToken,
} from './deviceToken.web';

describe('deviceToken on the web', () => {
  it('has no registered device token and never touches the secure store', async () => {
    await saveRegisteredDeviceToken('fcm-token-1');

    await expect(getRegisteredDeviceToken()).resolves.toBeNull();
    await expect(clearRegisteredDeviceToken()).resolves.toBeUndefined();
    expect(SecureStore.getItemAsync).not.toHaveBeenCalled();
    expect(SecureStore.setItemAsync).not.toHaveBeenCalled();
    expect(SecureStore.deleteItemAsync).not.toHaveBeenCalled();
  });
});
