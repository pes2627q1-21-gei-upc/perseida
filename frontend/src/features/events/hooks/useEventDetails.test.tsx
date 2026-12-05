import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { lunarDetails, solarDetails } from '../../../../__mocks__/eventDetails';
import { AppError } from '../../../shared/errors';
import i18n from '../../../shared/i18n';
import { eventKeys } from './useEvents';
import { roundCoords, useEventDetails } from './useEventDetails';

const EVENT_ID = '01a19288-a3f6-7576-a37b-892803b0d593';

let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function requestedUrl(spy: jest.SpyInstance, call = 0): URL {
  const input = spy.mock.calls[call][0] as Request | string;
  return new URL(typeof input === 'string' ? input : input.url);
}

beforeEach(() => {
  // retryDelay 0 so the single retry does not slow the tests down.
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
});

afterEach(async () => {
  client.clear();
  jest.restoreAllMocks();
  await act(() => i18n.changeLanguage('ca'));
});

describe('eventKeys.detail', () => {
  it('keys the sheet by event, language and position', () => {
    expect(eventKeys.detail(EVENT_ID, 'ca', null)).toEqual([
      'events',
      'detail',
      EVENT_ID,
      'ca',
      null,
    ]);
    expect(eventKeys.detail(EVENT_ID, 'en', { latitude: 41.39, longitude: 2.16 })).toEqual([
      'events',
      'detail',
      EVENT_ID,
      'en',
      { latitude: 41.39, longitude: 2.16 },
    ]);
  });
});

describe('roundCoords', () => {
  it('rounds the position to two decimals (about a kilometre)', () => {
    expect(roundCoords({ latitude: 41.38742, longitude: -2.15999 })).toEqual({
      latitude: 41.39,
      longitude: -2.16,
    });
  });

  it('keeps a missing position missing', () => {
    expect(roundCoords(null)).toBeNull();
    expect(roundCoords(undefined)).toBeNull();
  });
});

describe('useEventDetails', () => {
  it('starts loading and then returns the sheet in the language of the app', async () => {
    await act(() => i18n.changeLanguage('es'));
    // The fetch waits for the test, so the pending state cannot be missed on a slow machine.
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      await gate;
      return jsonResponse(lunarDetails);
    });

    const { result } = await renderHook(() => useEventDetails(EVENT_ID), { wrapper });

    expect(result.current.isPending).toBe(true);
    release();
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual(lunarDetails);
    const url = requestedUrl(fetchSpy);
    expect(url.pathname).toBe(`/api/events/${EVENT_ID}/details`);
    expect(url.searchParams.get('lang')).toBe('es');
    expect(url.searchParams.has('lat')).toBe(false);
  });

  it('sends the position rounded to two decimals', async () => {
    const fetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => jsonResponse(solarDetails));

    const { result } = await renderHook(
      () => useEventDetails(EVENT_ID, { latitude: 41.38742, longitude: 2.15999 }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    const url = requestedUrl(fetchSpy);
    expect(url.searchParams.get('lat')).toBe('41.39');
    expect(url.searchParams.get('lon')).toBe('2.16');
  });

  it('asks once for two positions that round to the same one', async () => {
    const fetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => jsonResponse(solarDetails));
    const { result, rerender } = await renderHook(
      ({ latitude }: { latitude: number }) =>
        useEventDetails(EVENT_ID, { latitude, longitude: 2.16 }),
      { wrapper, initialProps: { latitude: 41.391 } },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    await rerender({ latitude: 41.394 });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('does not ask without an event id', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch');

    const { result } = await renderHook(() => useEventDetails(undefined), { wrapper });

    expect(result.current.fetchStatus).toBe('idle');
    expect(result.current.isPending).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('does not ask with an empty event id', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch');

    const { result } = await renderHook(() => useEventDetails(''), { wrapper });

    expect(result.current.fetchStatus).toBe('idle');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('does not retry an event that does not exist', async () => {
    const fetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => problemResponse(404, 'EVENT_NOT_FOUND'));

    const { result } = await renderHook(() => useEventDetails(EVENT_ID), { wrapper });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toBeInstanceOf(AppError);
    expect(result.current.error).toMatchObject({ code: 'EVENT_NOT_FOUND', retryable: false });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('retries once when the failure is transient', async () => {
    const fetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementationOnce(async () => problemResponse(503, 'SERVICE_UNAVAILABLE'))
      .mockImplementation(async () => jsonResponse(lunarDetails));

    const { result } = await renderHook(() => useEventDetails(EVENT_ID), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('gives up after the single retry', async () => {
    const fetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => problemResponse(503, 'SERVICE_UNAVAILABLE'));

    const { result } = await renderHook(() => useEventDetails(EVENT_ID), { wrapper });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(result.current.error).toMatchObject({ retryable: true });
  });

  it('keeps the sheet fresh for five minutes', async () => {
    const fetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => jsonResponse(lunarDetails));
    const first = await renderHook(() => useEventDetails(EVENT_ID), { wrapper });
    await waitFor(() => expect(first.result.current.isSuccess).toBe(true));

    const second = await renderHook(() => useEventDetails(EVENT_ID), { wrapper });

    expect(second.result.current.isSuccess).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
