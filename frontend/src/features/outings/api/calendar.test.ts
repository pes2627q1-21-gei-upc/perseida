import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { AppError } from '../../../shared/errors';
import { handIcsToCalendar } from '../../../shared/calendar/handIcs';
import { saveTokens } from '../../auth/tokenStorage';
import { exportOutingCalendar } from './calendar';

// TG-868: the .ics of an outing is asked for with the session and handed to the calendar the same
// way as the one of an event (whose phone and web paths have their own tests).
jest.mock('../../../shared/calendar/handIcs', () => ({ handIcsToCalendar: jest.fn() }));

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

const ICS = 'BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n';

beforeEach(async () => {
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

function answer(response: () => Response) {
  return jest.spyOn(globalThis, 'fetch').mockImplementation(async () => response());
}

it('asks for the file with the session and hands it to the calendar', async () => {
  const spy = answer(
    () => new Response(ICS, { status: 200, headers: { 'content-type': 'text/calendar' } }),
  );

  await exportOutingCalendar('out-1');

  const request = spy.mock.calls[0]![0] as Request;
  expect(new URL(request.url).pathname).toBe('/api/outings/out-1/calendar.ics');
  expect(request.headers.get('Authorization')).toBe('Bearer access-1');
  expect(handIcsToCalendar).toHaveBeenCalledWith(ICS, 'perseida-out-1.ics');
});

it('hands nothing over when the outing no longer exists', async () => {
  answer(() => problemResponse(404, 'OUTING_NOT_FOUND'));

  await expect(exportOutingCalendar('out-1')).rejects.toMatchObject({ code: 'OUTING_NOT_FOUND' });
  expect(handIcsToCalendar).not.toHaveBeenCalled();
});

it('rejects an answer with no file in it', async () => {
  answer(() => jsonResponse(undefined, 204));

  await expect(exportOutingCalendar('out-1')).rejects.toBeInstanceOf(AppError);
  expect(handIcsToCalendar).not.toHaveBeenCalled();
});
