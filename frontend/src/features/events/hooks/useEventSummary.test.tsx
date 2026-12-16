import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { launchEvent, lunarEvent, meteorShowerEvent } from '../../../../__mocks__/events';
import { AppError } from '../../../shared/errors';
import { type ClassifiedEvents, classifyEvents } from '../classifyEvents';
import { eventKeys } from './useEvents';
import { useEventSummary } from './useEventSummary';

// TG-964 (US TG-950): the event of the page of the summary. There is no endpoint by id, so it
// comes from the cache that the map and the list fill when they open it (eventKeys.summary), and
// if it is not there (a reload on the web) from the events of the map.
type MapQuery = {
  data: ClassifiedEvents | undefined;
  isLoading: boolean;
  error: AppError | null;
  refetch: jest.Mock;
};
let mockMap: MapQuery;
jest.mock('./useEvents', () => ({
  ...jest.requireActual<typeof import('./useEvents')>('./useEvents'),
  useMapEvents: () => mockMap,
}));

const events = classifyEvents([meteorShowerEvent], [launchEvent, lunarEvent]);
const launch = events.all.find((event) => event.id === launchEvent.id)!;
const NETWORK = new AppError({ kind: 'network', code: 'NETWORK_ERROR', retryable: true });

let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function map(partial: Partial<MapQuery>) {
  mockMap = { data: undefined, isLoading: false, error: null, refetch: jest.fn(), ...partial };
}

beforeEach(() => {
  client = new QueryClient();
  map({});
});

afterEach(() => {
  client.clear();
});

describe('useEventSummary (TG-964)', () => {
  it('is ready with the event the map or the list put in the cache', async () => {
    client.setQueryData(eventKeys.summary(launch.id), launch);

    const { result } = await renderHook(() => useEventSummary(launch.id), { wrapper });

    expect(result.current).toMatchObject({ status: 'ready', event: launch });
  });

  it('prefers the cache to the events of the map, and does not wait for the map', async () => {
    client.setQueryData(eventKeys.summary(launch.id), { ...launch, title: 'From the cache' });
    map({ isLoading: true });

    const { result } = await renderHook(() => useEventSummary(launch.id), { wrapper });

    expect(result.current).toMatchObject({
      status: 'ready',
      event: { id: launch.id, title: 'From the cache' },
    });
  });

  it('looks the event up in the events of the map when it is not in the cache (web reload)', async () => {
    map({ data: events });

    const { result } = await renderHook(() => useEventSummary(launch.id), { wrapper });

    expect(result.current).toMatchObject({ status: 'ready', event: launch });
  });

  it('also finds an event that is active now, in the map events', async () => {
    map({ data: events });

    const { result } = await renderHook(() => useEventSummary(meteorShowerEvent.id), { wrapper });

    expect(result.current).toMatchObject({
      status: 'ready',
      event: { id: meteorShowerEvent.id, status: 'active' },
    });
  });

  it('is loading while the events of the map load and the cache has nothing', async () => {
    map({ isLoading: true });

    const { result } = await renderHook(() => useEventSummary(launch.id), { wrapper });

    expect(result.current.status).toBe('loading');
  });

  it('is missing when the map has loaded and the event is not in it (EVENT_NOT_FOUND)', async () => {
    map({ data: events });

    const { result } = await renderHook(() => useEventSummary('unknown-id'), { wrapper });

    expect(result.current.status).toBe('missing');
  });

  it('is missing without an id, and does not wait for the map', async () => {
    map({ isLoading: true });

    const { result } = await renderHook(() => useEventSummary(''), { wrapper });

    expect(result.current.status).toBe('missing');
  });

  it('is an error, with its AppError and a retry that asks the map again, when the map fails and the cache has nothing', async () => {
    map({ error: NETWORK });

    const { result } = await renderHook(() => useEventSummary(launch.id), { wrapper });

    expect(result.current.status).toBe('error');
    if (result.current.status !== 'error') throw new Error('unreachable');
    expect(result.current.error).toBe(NETWORK);
    result.current.refetch();
    expect(mockMap.refetch).toHaveBeenCalledTimes(1);
  });

  it('keeps showing the event of the map when a refresh fails: data wins over the error', async () => {
    map({ data: events, error: NETWORK });

    const { result } = await renderHook(() => useEventSummary(launch.id), { wrapper });

    expect(result.current).toMatchObject({ status: 'ready', event: launch });
  });
});
