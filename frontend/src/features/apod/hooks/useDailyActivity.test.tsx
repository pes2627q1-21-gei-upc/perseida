import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { achievementKeys } from '../../achievements/hooks/useMyAchievements';
import { registerDailyActivity } from '../api/registerDailyActivity';
import { useDailyActivity } from './useDailyActivity';

jest.mock('../api/registerDailyActivity', () => ({ registerDailyActivity: jest.fn() }));

// The screen gains focus whenever the test calls the last callback given to useFocusEffect.
let mockFocus: (() => void) | undefined;
jest.mock('expo-router', () => ({
  useFocusEffect: (callback: () => void) => {
    mockFocus = callback;
  },
}));

const register = jest.mocked(registerDailyActivity);
let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

async function focus() {
  await act(async () => mockFocus?.());
}

beforeEach(() => {
  client = new QueryClient();
  mockFocus = undefined;
});

afterEach(() => {
  client.clear();
  jest.clearAllMocks();
});

describe('useDailyActivity (TG-862)', () => {
  it('counts the day every time the image of the day gains focus', async () => {
    register.mockResolvedValue(true);
    await renderHook(() => useDailyActivity(), { wrapper });

    await focus();
    await focus();

    await waitFor(() => expect(register).toHaveBeenCalledTimes(2));
  });

  it('refreshes the achievements, so the profile still mounted in the tabs shows them', async () => {
    register.mockResolvedValue(true);
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    await renderHook(() => useDailyActivity(), { wrapper });

    await focus();

    await waitFor(() =>
      expect(invalidate).toHaveBeenCalledWith({ queryKey: achievementKeys.mine() }),
    );
  });

  it('leaves the achievements alone when nothing was counted (no session)', async () => {
    register.mockResolvedValue(false);
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    await renderHook(() => useDailyActivity(), { wrapper });

    await focus();

    await waitFor(() => expect(register).toHaveBeenCalledTimes(1));
    await act(async () => {});
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('does not break the screen when the day cannot be counted (offline, 5xx)', async () => {
    register.mockRejectedValue(new Error('offline'));
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    await renderHook(() => useDailyActivity(), { wrapper });

    await focus();

    await waitFor(() => expect(register).toHaveBeenCalledTimes(1));
    await act(async () => {});
    expect(invalidate).not.toHaveBeenCalled();
  });
});
