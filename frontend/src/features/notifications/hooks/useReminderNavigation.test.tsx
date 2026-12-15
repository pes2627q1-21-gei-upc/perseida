import { act, renderHook, waitFor } from '@testing-library/react-native';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { reminderResponse } from '../../../../__mocks__/notifications';
import { useReminderNavigation } from './useReminderNavigation';

jest.mock('expo-notifications', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- jest.mock factories cannot import
  require('../../../../__mocks__/notifications').createNotificationsMock(),
);

const mockRouter = { navigate: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

const N = Notifications as unknown as jest.Mocked<typeof Notifications> & {
  __emitResponse: (response: unknown) => void;
  __setLastResponse: (response: unknown) => void;
  __responseListenerCount: () => number;
  __reset: () => void;
};

const EVENT_ID = '01a19288-a3f6-7576-a37b-8926ca81b8fe';
const reminder = (identifier = 'n-1', eventId = EVENT_ID) =>
  reminderResponse(
    { type: 'event_reminder', event_id: eventId, category: 'launch', lead_time: '1h' },
    identifier,
  );

beforeEach(() => {
  jest.replaceProperty(Platform, 'OS', 'android');
  N.__reset();
  N.addNotificationResponseReceivedListener.mockClear();
  N.getLastNotificationResponseAsync.mockClear();
  N.clearLastNotificationResponse.mockClear();
  mockRouter.navigate.mockClear();
});

afterEach(() => jest.restoreAllMocks());

describe('useReminderNavigation (TG-75 criterion: tap opens the event)', () => {
  it('forgets the response once handled, so a remount (logout, login) never replays it', async () => {
    N.__setLastResponse(reminder('ghost'));
    const first = await renderHook(() => useReminderNavigation(true));
    await waitFor(() => expect(mockRouter.navigate).toHaveBeenCalledTimes(1));
    expect(N.clearLastNotificationResponse).toHaveBeenCalledTimes(1);
    await first.unmount();

    await renderHook(() => useReminderNavigation(true));
    await waitFor(() => expect(N.getLastNotificationResponseAsync).toHaveBeenCalledTimes(2));

    expect(mockRouter.navigate).toHaveBeenCalledTimes(1);
  });

  it('forgets the response also when the tap arrives through the listener', async () => {
    await renderHook(() => useReminderNavigation(true));

    await act(async () => N.__emitResponse(reminder('live')));

    expect(N.clearLastNotificationResponse).toHaveBeenCalledTimes(1);
  });

  it('does not clear the response of a notification that is not a reminder', async () => {
    await renderHook(() => useReminderNavigation(true));

    await act(async () => N.__emitResponse(reminderResponse({ type: 'chat_message' }, 'chat')));

    expect(N.clearLastNotificationResponse).not.toHaveBeenCalled();
  });

  it('opens the map with the event when a reminder is tapped', async () => {
    await renderHook(() => useReminderNavigation(true));

    await act(async () => N.__emitResponse(reminder()));

    expect(mockRouter.navigate).toHaveBeenCalledTimes(1);
    expect(mockRouter.navigate).toHaveBeenCalledWith({
      pathname: '/map',
      params: { eventId: EVENT_ID },
    });
  });

  it('handles the reminder that started the app (cold start) once the hook is enabled', async () => {
    N.__setLastResponse(reminder('cold-1'));

    await renderHook(() => useReminderNavigation(true));

    await waitFor(() => expect(mockRouter.navigate).toHaveBeenCalledTimes(1));
    expect(mockRouter.navigate).toHaveBeenCalledWith({
      pathname: '/map',
      params: { eventId: EVENT_ID },
    });
    expect(N.getLastNotificationResponseAsync).toHaveBeenCalledTimes(1);
  });

  it('does not navigate when there is no last response', async () => {
    await renderHook(() => useReminderNavigation(true));

    await waitFor(() => expect(N.getLastNotificationResponseAsync).toHaveBeenCalled());
    expect(mockRouter.navigate).not.toHaveBeenCalled();
  });

  it('never handles the same notification twice (cold start plus listener)', async () => {
    N.__setLastResponse(reminder('same'));
    await renderHook(() => useReminderNavigation(true));
    await waitFor(() => expect(mockRouter.navigate).toHaveBeenCalledTimes(1));

    await act(async () => N.__emitResponse(reminder('same')));

    expect(mockRouter.navigate).toHaveBeenCalledTimes(1);
  });

  it('handles a different notification of the same event', async () => {
    await renderHook(() => useReminderNavigation(true));

    await act(async () => N.__emitResponse(reminder('a')));
    await act(async () => N.__emitResponse(reminder('b')));

    expect(mockRouter.navigate).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['a chat push', { type: 'chat_message', room_id: 'r1' }],
    ['no data', undefined],
    ['a reminder without event id', { type: 'event_reminder' }],
  ])('ignores %s', async (_name, data) => {
    await renderHook(() => useReminderNavigation(true));

    await act(async () => N.__emitResponse(reminderResponse(data, 'x')));

    expect(mockRouter.navigate).not.toHaveBeenCalled();
  });

  it('registers nothing and reads nothing while it is not enabled', async () => {
    N.__setLastResponse(reminder('early'));

    await renderHook(() => useReminderNavigation(false));

    expect(N.addNotificationResponseReceivedListener).not.toHaveBeenCalled();
    expect(N.getLastNotificationResponseAsync).not.toHaveBeenCalled();
    expect(mockRouter.navigate).not.toHaveBeenCalled();
  });

  it('handles the tap made before the session was ready when it becomes enabled', async () => {
    N.__setLastResponse(reminder('early'));
    const { rerender } = await renderHook(
      ({ enabled }: { enabled: boolean }) => useReminderNavigation(enabled),
      { initialProps: { enabled: false } },
    );
    expect(mockRouter.navigate).not.toHaveBeenCalled();

    await rerender({ enabled: true });

    await waitFor(() => expect(mockRouter.navigate).toHaveBeenCalledTimes(1));
  });

  it('removes the listener on unmount and when it gets disabled', async () => {
    const { rerender, unmount } = await renderHook(
      ({ enabled }: { enabled: boolean }) => useReminderNavigation(enabled),
      { initialProps: { enabled: true } },
    );
    expect(N.__responseListenerCount()).toBe(1);

    await rerender({ enabled: false });
    expect(N.__responseListenerCount()).toBe(0);

    await rerender({ enabled: true });
    expect(N.__responseListenerCount()).toBe(1);
    await unmount();
    expect(N.__responseListenerCount()).toBe(0);
  });

  it('does nothing outside Android', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    N.__setLastResponse(reminder('cold'));

    await renderHook(() => useReminderNavigation(true));

    expect(N.addNotificationResponseReceivedListener).not.toHaveBeenCalled();
    expect(N.getLastNotificationResponseAsync).not.toHaveBeenCalled();
    expect(mockRouter.navigate).not.toHaveBeenCalled();
  });
});

describe('useReminderNavigation (TG-892: the other notices)', () => {
  it.each([
    [
      'new_follower',
      { type: 'new_follower', user_id: 'u-1' },
      { pathname: '/users/[id]', params: { id: 'u-1' } },
    ],
    [
      'photo_vote',
      { type: 'photo_vote', event_id: EVENT_ID },
      { pathname: '/map', params: { eventId: EVENT_ID } },
    ],
    ['daily_image', { type: 'daily_image', date: '2026-12-14' }, { pathname: '/apod' }],
  ])('opens the screen of a tapped %s', async (type, data, route) => {
    await renderHook(() => useReminderNavigation(true));

    await act(async () => N.__emitResponse(reminderResponse(data, type)));

    expect(mockRouter.navigate).toHaveBeenCalledWith(route);
    expect(N.clearLastNotificationResponse).toHaveBeenCalledTimes(1);
  });

  it('opens it also when the tap started the app', async () => {
    N.__setLastResponse(reminderResponse({ type: 'new_follower', user_id: 'u-1' }, 'cold'));

    await renderHook(() => useReminderNavigation(true));

    await waitFor(() => expect(mockRouter.navigate).toHaveBeenCalledTimes(1));
  });
});
