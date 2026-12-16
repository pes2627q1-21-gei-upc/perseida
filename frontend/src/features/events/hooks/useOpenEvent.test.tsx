import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { launchEvent, lunarEvent } from '../../../../__mocks__/events';
import { classifyEvents } from '../classifyEvents';
import { eventKeys } from './useEvents';
import { useOpenEvent } from './useOpenEvent';

// TG-964 (US TG-950): there is no endpoint to ask for one event, so the page of the summary reads
// the event from the cache of TanStack Query: whoever opens it puts it there first.
const mockRouter = { push: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

const { all } = classifyEvents([lunarEvent], [launchEvent]);
const [moon, launch] = [
  all.find((e) => e.id === lunarEvent.id)!,
  all.find((e) => e.id === launchEvent.id)!,
];

let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  client = new QueryClient();
});

afterEach(() => {
  client.clear();
  jest.clearAllMocks();
});

describe('eventKeys.summary (TG-964)', () => {
  it('keys the summary of an event by its id, under the events', () => {
    expect(eventKeys.summary('abc')).toEqual(['events', 'summary', 'abc']);
  });
});

describe('useOpenEvent (TG-964)', () => {
  it('puts the event in the cache under its summary key', async () => {
    const { result } = await renderHook(() => useOpenEvent(), { wrapper });

    result.current(launch);

    expect(client.getQueryData(eventKeys.summary(launch.id))).toEqual(launch);
  });

  it('goes to the page of the summary of the event', async () => {
    const { result } = await renderHook(() => useOpenEvent(), { wrapper });

    result.current(launch);

    expect(mockRouter.push).toHaveBeenCalledTimes(1);
    expect(mockRouter.push).toHaveBeenCalledWith(`/events/summary/${launch.id}`);
  });

  it('has the event in the cache before it goes to the page, so the page never starts empty', async () => {
    let cachedWhenPushed: unknown;
    mockRouter.push.mockImplementationOnce(() => {
      cachedWhenPushed = client.getQueryData(eventKeys.summary(launch.id));
    });
    const { result } = await renderHook(() => useOpenEvent(), { wrapper });

    result.current(launch);

    expect(cachedWhenPushed).toEqual(launch);
  });

  it('keeps the summaries of other events apart, and replaces the one of the same event', async () => {
    const { result } = await renderHook(() => useOpenEvent(), { wrapper });

    result.current(launch);
    result.current(moon);
    result.current({ ...launch, title: 'Renamed launch' });

    expect(client.getQueryData(eventKeys.summary(moon.id))).toEqual(moon);
    expect(client.getQueryData(eventKeys.summary(launch.id))).toEqual({
      ...launch,
      title: 'Renamed launch',
    });
    expect(mockRouter.push).toHaveBeenLastCalledWith(`/events/summary/${launch.id}`);
  });
});
