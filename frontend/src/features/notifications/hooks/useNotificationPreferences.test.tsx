import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { AppError } from '../../../shared/errors';
import { saveTokens } from '../../auth/tokenStorage';
import {
  notificationPreferencesKeys,
  useNotificationPreferences,
} from './useNotificationPreferences';
import { useSaveNotificationPreferences } from './useSaveNotificationPreferences';

// SecureStore is native: an in-memory store stands in for the device keychain.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

const stored = {
  categories: ['lunar'] as 'lunar'[],
  lead_times: ['1d'] as '1d'[],
  location: null,
};
const next = {
  categories: ['solar', 'launch'] as ('solar' | 'launch')[],
  lead_times: ['1h', '7d'] as ('1h' | '7d')[],
  location: { latitude: 41.3874, longitude: 2.1686, radius_km: 50 },
};

let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(async () => {
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
});

afterEach(() => {
  client.clear();
  jest.restoreAllMocks();
});

describe('notificationPreferencesKeys (TG-74)', () => {
  it('has its own stable key', () => {
    expect(notificationPreferencesKeys.all).toEqual(notificationPreferencesKeys.all);
    expect(notificationPreferencesKeys.all[0]).toBe('notification-preferences');
  });
});

describe('useNotificationPreferences (TG-74)', () => {
  it('loads the preferences and caches them under its key', async () => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(async () => jsonResponse(stored));

    const { result } = await renderHook(() => useNotificationPreferences(), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual(stored);
    expect(client.getQueryData(notificationPreferencesKeys.all)).toEqual(stored);
  });

  it('retries once on a transient error and then ends in error with an AppError', async () => {
    const spy = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => problemResponse(500, 'INTERNAL_ERROR'));

    const { result } = await renderHook(() => useNotificationPreferences(), { wrapper });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toBeInstanceOf(AppError);
    expect(spy).toHaveBeenCalledTimes(2);
  });
});

describe('useSaveNotificationPreferences (TG-74)', () => {
  beforeEach(() => {
    client.setQueryData(notificationPreferencesKeys.all, stored);
  });

  it('sends the PUT and puts the answer of the API in the cache', async () => {
    const spy = jest.spyOn(globalThis, 'fetch').mockImplementation(async () => jsonResponse(next));
    const { result } = await renderHook(() => useSaveNotificationPreferences(), { wrapper });

    await act(async () => {
      result.current.mutate(next);
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect((spy.mock.calls[0][0] as Request).method).toBe('PUT');
    expect(client.getQueryData(notificationPreferencesKeys.all)).toEqual(next);
  });

  it('does not touch the cache before the API answers (no optimistic update)', async () => {
    let answer!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => {
      answer = resolve;
    });
    jest.spyOn(globalThis, 'fetch').mockImplementation(() => pending);
    const { result } = await renderHook(() => useSaveNotificationPreferences(), { wrapper });

    await act(async () => {
      result.current.mutate(next);
    });

    await waitFor(() => expect(result.current.isPending).toBe(true));
    expect(client.getQueryData(notificationPreferencesKeys.all)).toEqual(stored);
    await act(async () => answer(jsonResponse(next)));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
  });

  it('keeps the cache as it was and exposes the AppError with its field errors when it fails', async () => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      problemResponse(422, 'VALIDATION_ERROR', {
        errors: [{ field: 'lead_times', message: 'Field required', type: 'missing' }],
      }),
    );
    const { result } = await renderHook(() => useSaveNotificationPreferences(), { wrapper });

    await act(async () => {
      result.current.mutate(next);
    });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toBeInstanceOf(AppError);
    expect(result.current.error).toMatchObject({
      code: 'VALIDATION_ERROR',
      fieldErrors: [{ field: 'lead_times' }],
    });
    expect(client.getQueryData(notificationPreferencesKeys.all)).toEqual(stored);
  });
});
