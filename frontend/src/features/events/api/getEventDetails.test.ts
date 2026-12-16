import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { lunarDetails, solarDetails } from '../../../../__mocks__/eventDetails';
import { AppError } from '../../../shared/errors';
import { getEventDetails } from './getEventDetails';

const EVENT_ID = '01a19288-a3f6-7576-a37b-892803b0d593';

afterEach(() => {
  jest.restoreAllMocks();
});

function requestedUrl(spy: jest.SpyInstance): URL {
  const input = spy.mock.calls[0][0] as Request | string;
  return new URL(typeof input === 'string' ? input : input.url);
}

describe('getEventDetails', () => {
  it('returns the sheet of /api/events/{id}/details in the language asked for', async () => {
    const fetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => jsonResponse(lunarDetails));

    await expect(getEventDetails({ event_id: EVENT_ID, lang: 'es' })).resolves.toEqual(
      lunarDetails,
    );
    const url = requestedUrl(fetchSpy);
    expect(url.pathname).toBe(`/api/events/${EVENT_ID}/details`);
    expect(url.searchParams.get('lang')).toBe('es');
    expect(url.searchParams.has('lat')).toBe(false);
    expect(url.searchParams.has('lon')).toBe(false);
  });

  it('sends the position for the local circumstances of a solar eclipse', async () => {
    const fetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => jsonResponse(solarDetails));

    await getEventDetails({ event_id: EVENT_ID, lang: 'ca', lat: 41.39, lon: 2.16 });

    const url = requestedUrl(fetchSpy);
    expect(url.searchParams.get('lat')).toBe('41.39');
    expect(url.searchParams.get('lon')).toBe('2.16');
  });

  it('rejects with the AppError of the code when the event does not exist', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => problemResponse(404, 'EVENT_NOT_FOUND'));

    const failure = await getEventDetails({ event_id: EVENT_ID, lang: 'en' }).catch(
      (error: unknown) => error,
    );

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ code: 'EVENT_NOT_FOUND', status: 404, retryable: false });
  });

  it('rejects with a retryable AppError when the network fails', async () => {
    jest.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Network request failed'));

    const failure = await getEventDetails({ event_id: EVENT_ID, lang: 'en' }).catch(
      (error: unknown) => error,
    );

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ kind: 'network', retryable: true });
  });

  it('rejects with a non-retryable AppError when a 200 comes without a body', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => new Response(null, { status: 200 }));

    const failure = await getEventDetails({ event_id: EVENT_ID, lang: 'en' }).catch(
      (error: unknown) => error,
    );

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ code: 'INVALID_RESPONSE', status: 200, retryable: false });
  });
});
