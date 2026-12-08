import type * as SeenStorage from './seenStorage';

function loadModule(): typeof SeenStorage {
  return jest.requireActual<typeof SeenStorage>('./seenStorage.web');
}

function setLocalStorage(value: unknown) {
  Object.defineProperty(globalThis, 'localStorage', {
    value,
    configurable: true,
    writable: true,
  });
}

afterEach(() => {
  Reflect.deleteProperty(globalThis, 'localStorage');
});

describe('seenStorage (web)', () => {
  it('keeps the value in localStorage and reads it back', async () => {
    const data = new Map<string, string>();
    setLocalStorage({
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
    });
    const { readValue, writeValue } = loadModule();

    expect(await readValue('perseida.seenStories.u1')).toBeNull();
    await writeValue('perseida.seenStories.u1', 's1,s2');

    expect(data.get('perseida.seenStories.u1')).toBe('s1,s2');
    expect(await readValue('perseida.seenStories.u1')).toBe('s1,s2');
  });
});
