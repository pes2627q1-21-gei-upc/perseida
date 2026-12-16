import {
  clearRegisteredDeviceToken,
  getRegisteredDeviceToken,
  saveRegisteredDeviceToken,
} from './deviceToken';
import { clearSession } from './session';

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

describe('deviceToken (TG-73 criterion 13)', () => {
  it('is null until a token is registered', async () => {
    await clearRegisteredDeviceToken();
    expect(await getRegisteredDeviceToken()).toBeNull();
  });

  it('keeps the last registered token and forgets it when cleared', async () => {
    await saveRegisteredDeviceToken('fcm-1');
    expect(await getRegisteredDeviceToken()).toBe('fcm-1');
    await clearRegisteredDeviceToken();
    expect(await getRegisteredDeviceToken()).toBeNull();
  });

  it('is forgotten by clearSession', async () => {
    await saveRegisteredDeviceToken('fcm-1');
    await clearSession();
    expect(await getRegisteredDeviceToken()).toBeNull();
  });
});
