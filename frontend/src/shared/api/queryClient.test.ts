/**
 * TG-793 (TG-66, criteri 6): what was already loaded can be read without connection, so the
 * queries of the persisted whitelist do not leave memory when no screen is watching them.
 */
import { dehydrate, hydrate, QueryClient } from '@tanstack/react-query';

import { queryClient } from './queryClient';

const ONE_HOUR_MS = 60 * 60 * 1000;

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  queryClient.clear();
  jest.useRealTimers();
});

describe('queryClient (TG-793)', () => {
  it('keeps a whitelisted answer that no screen watches', () => {
    queryClient.setQueryData(['outings', 'detail', 'o1'], { id: 'o1' });

    jest.advanceTimersByTime(ONE_HOUR_MS);

    expect(queryClient.getQueryData(['outings', 'detail', 'o1'])).toEqual({ id: 'o1' });
  });

  it('keeps a whitelisted answer restored from the database', () => {
    const source = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    source.setQueryData(['apod', 'today'], { title: 'M31' });

    hydrate(queryClient, dehydrate(source));
    jest.advanceTimersByTime(ONE_HOUR_MS);

    expect(queryClient.getQueryData(['apod', 'today'])).toEqual({ title: 'M31' });
  });

  it('keeps the list of the Events tab, so it can be read without connection', () => {
    const key = ['events', 'search', { categories: [], range: 30, near: null }];
    queryClient.setQueryData(key, [{ id: 'e1' }]);

    jest.advanceTimersByTime(ONE_HOUR_MS);

    expect(queryClient.getQueryData(key)).toEqual([{ id: 'e1' }]);
  });

  it('keeps the event of the summary page after a stay in the chat or the zones (TG-950)', () => {
    const key = ['events', 'summary', 'e1'];
    queryClient.setQueryData(key, { id: 'e1' });

    jest.advanceTimersByTime(ONE_HOUR_MS);

    expect(queryClient.getQueryData(key)).toEqual({ id: 'e1' });
  });

  it('still drops an answer outside the whitelist', () => {
    queryClient.setQueryData(['profile', 'public', 'u2'], []);

    jest.advanceTimersByTime(ONE_HOUR_MS);

    expect(queryClient.getQueryData(['profile', 'public', 'u2'])).toBeUndefined();
  });
});
