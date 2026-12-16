/**
 * TG-66 criteri 7 (review de la PR #239): on the web there is no keychain, so the marker of a wipe
 * still to be done lives in localStorage.
 */
import { clearWipePending, isWipePending, markWipePending } from './wipeMarker.web';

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

it('remembers the pending wipe until it is cleared', async () => {
  expect(await isWipePending()).toBe(false);

  await markWipePending();
  expect(await isWipePending()).toBe(true);

  await clearWipePending();
  expect(await isWipePending()).toBe(false);
});

it('without storage nothing is pending and nothing fails', async () => {
  Reflect.deleteProperty(globalThis, 'localStorage');

  await expect(markWipePending()).resolves.toBeUndefined();
  await expect(clearWipePending()).resolves.toBeUndefined();
  expect(await isWipePending()).toBe(false);
});
