import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { AppError } from '../../../shared/errors';
import * as tokenStorage from '../../auth/tokenStorage';
import { jsonResponse, mockPublicUser, problemResponse } from '../../../../__mocks__/profile';
import { publicUserKeys, usePublicUser } from '../hooks/usePublicUser';

let queryClient: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  jest
    .spyOn(tokenStorage, 'getTokens')
    .mockResolvedValue({ accessToken: 'acc', refreshToken: 'ref' });
});

afterEach(() => {
  queryClient.clear();
  jest.restoreAllMocks();
});

describe('usePublicUser (TG-669)', () => {
  it('resolves with the public profile of the user', async () => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(async () => jsonResponse(mockPublicUser));

    const { result } = await renderHook(() => usePublicUser(mockPublicUser.id), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual(mockPublicUser);
  });

  it('exposes USER_NOT_FOUND as an AppError, without retrying it', async () => {
    const fetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => problemResponse(404, 'USER_NOT_FOUND'));
    queryClient = new QueryClient();

    const { result } = await renderHook(() => usePublicUser('missing'), { wrapper });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toBeInstanceOf(AppError);
    expect(result.current.error).toMatchObject({ code: 'USER_NOT_FOUND' });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('retries once a transient failure', async () => {
    const fetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementationOnce(async () => problemResponse(503, 'SERVICE_UNAVAILABLE'))
      .mockImplementation(async () => jsonResponse(mockPublicUser));
    queryClient = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });

    const { result } = await renderHook(() => usePublicUser(mockPublicUser.id), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('gives up after one retry when the failure keeps happening', async () => {
    const fetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => problemResponse(503, 'SERVICE_UNAVAILABLE'));
    queryClient = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });

    const { result } = await renderHook(() => usePublicUser(mockPublicUser.id), { wrapper });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('does not ask for anything without an id', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch');

    const { result } = await renderHook(() => usePublicUser(''), { wrapper });

    expect(result.current.fetchStatus).toBe('idle');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('has one query key per user', () => {
    expect(publicUserKeys.one('a')).toEqual(['profile', 'public', 'a']);
    expect(publicUserKeys.one('a')).not.toEqual(publicUserKeys.one('b'));
  });
});
