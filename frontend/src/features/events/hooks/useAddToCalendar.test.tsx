import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { AppError } from '../../../shared/errors';
import { achievementKeys } from '../../achievements/hooks/useMyAchievements';
import { exportEventCalendar } from '../api/calendar';
import { useAddToCalendar } from './useAddToCalendar';

jest.mock('../api/calendar');

const exportMock = jest.mocked(exportEventCalendar);

let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  exportMock.mockReset();
});

// TG-76: the button of the event sheet hands the event to the calendar.
describe('useAddToCalendar (TG-76)', () => {
  it('exports the calendar of the event it is given', async () => {
    exportMock.mockResolvedValue(undefined);
    const { result } = await renderHook(() => useAddToCalendar(), { wrapper });

    await act(async () => result.current.mutate('event-1'));

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(exportMock).toHaveBeenCalledTimes(1);
    expect(exportMock.mock.calls[0][0]).toBe('event-1');
  });

  it('TG-862 refreshes the achievements once exported, so the counter on screen moves', async () => {
    exportMock.mockResolvedValue(undefined);
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    const { result } = await renderHook(() => useAddToCalendar(), { wrapper });

    await act(async () => result.current.mutate('event-1'));

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: achievementKeys.mine() });
  });

  it('TG-862 leaves the achievements alone when the export fails', async () => {
    exportMock.mockRejectedValue(
      new AppError({ kind: 'http', code: 'EVENT_NOT_FOUND', status: 404, retryable: false }),
    );
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    const { result } = await renderHook(() => useAddToCalendar(), { wrapper });

    await act(async () => result.current.mutate('event-1'));

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('is pending while the export is in progress', async () => {
    let finish: () => void = () => undefined;
    exportMock.mockImplementation(() => new Promise<void>((resolve) => (finish = resolve)));
    const { result } = await renderHook(() => useAddToCalendar(), { wrapper });
    expect(result.current.isPending).toBe(false);

    await act(async () => result.current.mutate('event-1'));
    await waitFor(() => expect(result.current.isPending).toBe(true));

    await act(async () => finish());
    await waitFor(() => expect(result.current.isPending).toBe(false));
  });

  it('keeps the AppError of a failed export in error', async () => {
    const failure = new AppError({
      kind: 'http',
      code: 'EVENT_NOT_FOUND',
      status: 404,
      retryable: false,
    });
    exportMock.mockRejectedValue(failure);
    const { result } = await renderHook(() => useAddToCalendar(), { wrapper });

    await act(async () => result.current.mutate('event-1'));

    await waitFor(() => expect(result.current.error).toBe(failure));
  });
});
