import { act, renderHook } from '@testing-library/react-native';

// Imported inside each test so a missing module fails that test (red), not the whole file.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const load = (): typeof import('./useDebouncedValue') => require('./useDebouncedValue');

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('useDebouncedValue (TG-78 TG-691)', () => {
  it('starts with the value it is given, with no wait', async () => {
    const { useDebouncedValue } = load();

    const { result } = await renderHook(() => useDebouncedValue('ana', 300));

    expect(result.current).toBe('ana');
  });

  it('changes only after the delay without new changes', async () => {
    const { useDebouncedValue } = load();
    const { result, rerender } = await renderHook(
      ({ value }: { value: string }) => useDebouncedValue(value, 300),
      { initialProps: { value: '' } },
    );

    await rerender({ value: 'ana' });
    await act(async () => {
      jest.advanceTimersByTime(299);
    });
    expect(result.current).toBe('');

    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(result.current).toBe('ana');
  });

  it('restarts the wait with each change and only gives the last value', async () => {
    const { useDebouncedValue } = load();
    const { result, rerender } = await renderHook(
      ({ value }: { value: string }) => useDebouncedValue(value, 300),
      { initialProps: { value: '' } },
    );

    await rerender({ value: 'a' });
    await act(async () => {
      jest.advanceTimersByTime(200);
    });
    await rerender({ value: 'an' });
    await act(async () => {
      jest.advanceTimersByTime(200);
    });
    // 400 ms since the first change, 200 since the last one: still the first value.
    expect(result.current).toBe('');

    await act(async () => {
      jest.advanceTimersByTime(100);
    });
    expect(result.current).toBe('an');
  });

  it('uses the delay it is given', async () => {
    const { useDebouncedValue } = load();
    const { result, rerender } = await renderHook(
      ({ value }: { value: string }) => useDebouncedValue(value, 50),
      { initialProps: { value: '' } },
    );

    await rerender({ value: 'x' });
    await act(async () => {
      jest.advanceTimersByTime(50);
    });

    expect(result.current).toBe('x');
  });

  it('leaves no timer behind when it unmounts', async () => {
    const { useDebouncedValue } = load();
    const { rerender, unmount } = await renderHook(
      ({ value }: { value: string }) => useDebouncedValue(value, 300),
      { initialProps: { value: '' } },
    );

    await rerender({ value: 'ana' });
    const clear = jest.spyOn(globalThis, 'clearTimeout');
    clear.mockClear();
    await unmount();

    // The pending wait of the hook is cancelled with the unmount.
    expect(clear).toHaveBeenCalled();
  });
});
