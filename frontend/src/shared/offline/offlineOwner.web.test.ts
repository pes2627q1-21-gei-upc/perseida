/**
 * TG-66 criteri 7 (review de la PR #271): on the web there is no keychain, so the owner of the
 * offline data lives in localStorage.
 */
import { clearOfflineOwner, getOfflineOwner, saveOfflineOwner } from './offlineOwner.web';

function setStorage(value: unknown) {
  Object.defineProperty(globalThis, 'localStorage', { value, configurable: true, writable: true });
}

beforeEach(() => {
  const data = new Map<string, string>();
  setStorage({
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  });
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, 'localStorage');
});

it('remembers the owner until it is cleared', async () => {
  expect(await getOfflineOwner()).toBeNull();

  await saveOfflineOwner('sub-1');
  expect(await getOfflineOwner()).toBe('sub-1');

  await clearOfflineOwner();
  expect(await getOfflineOwner()).toBeNull();
});

it('knows no owner when localStorage is not available', async () => {
  Reflect.deleteProperty(globalThis, 'localStorage');

  await saveOfflineOwner('sub-1');

  expect(await getOfflineOwner()).toBeNull();
});
