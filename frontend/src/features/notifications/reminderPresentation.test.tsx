import { renderHook } from '@testing-library/react-native';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { configureReminderPresentation, useReminderPresentation } from './reminderPresentation';

jest.mock('expo-notifications', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- jest.mock factories cannot import
  require('../../../__mocks__/notifications').createNotificationsMock(),
);

const mockLanguage = { current: 'ca' };
jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => `${mockLanguage.current}:${key}`,
    i18n: { language: mockLanguage.current },
  }),
}));

const N = Notifications as unknown as jest.Mocked<typeof Notifications> & {
  __getHandler: () => { handleNotification: (n: unknown) => Promise<unknown> } | undefined;
  __reset: () => void;
};

const t = ((key: string) => `t:${key}`) as never;

beforeEach(() => {
  jest.replaceProperty(Platform, 'OS', 'android');
  mockLanguage.current = 'ca';
  N.__reset();
  N.setNotificationHandler.mockClear();
  N.setNotificationChannelAsync.mockClear();
});

afterEach(() => jest.restoreAllMocks());

describe('configureReminderPresentation (TG-75: foreground banner and Android channel)', () => {
  const notificationWith = (data: unknown) => ({ request: { content: { data } } });
  const REMINDER_DATA = {
    type: 'event_reminder',
    event_id: '01a19288-a3f6-7576-a37b-8926ca81b8fe',
    category: 'launch',
    lead_time: '1h',
  };

  it('shows a reminder as a banner, in the list and with sound while the app is open', async () => {
    await configureReminderPresentation(t);

    const handler = N.__getHandler();
    expect(handler).toBeDefined();
    await expect(handler!.handleNotification(notificationWith(REMINDER_DATA))).resolves.toEqual({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    });
  });

  it.each([
    ['a new follower', { type: 'new_follower', user_id: 'u-1' }],
    ['a vote to a photo', { type: 'photo_vote', event_id: 'e-1' }],
    ['the picture of the day', { type: 'daily_image', date: '2026-12-14' }],
  ])('TG-892 also shows %s while the app is open', async (_name, data) => {
    await configureReminderPresentation(t);

    await expect(N.__getHandler()!.handleNotification(notificationWith(data))).resolves.toEqual({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    });
  });

  it.each([
    ['a chat push', { type: 'chat_message', room_id: 'r1' }],
    ['a push without data', undefined],
    ['a reminder without event id', { type: 'event_reminder' }],
  ])('keeps %s silent in the foreground, as before', async (_name, data) => {
    await configureReminderPresentation(t);

    await expect(N.__getHandler()!.handleNotification(notificationWith(data))).resolves.toEqual({
      shouldShowBanner: false,
      shouldShowList: false,
      shouldPlaySound: false,
      shouldSetBadge: false,
    });
  });

  it('creates the event-reminders channel with high importance and translated texts', async () => {
    await configureReminderPresentation(t);

    expect(N.setNotificationChannelAsync).toHaveBeenCalledTimes(1);
    const [id, config] = N.setNotificationChannelAsync.mock.calls[0] as unknown as [
      string,
      Record<string, unknown>,
    ];
    expect(id).toBe('event-reminders');
    expect(config).toMatchObject({
      name: 't:notifications.reminders.channel',
      description: 't:notifications.reminders.channelDescription',
      importance: Notifications.AndroidImportance.HIGH,
    });
    expect(Array.isArray(config.vibrationPattern)).toBe(true);
  });

  it('does not create the channel outside Android, but still sets the handler', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');

    await configureReminderPresentation(t);

    expect(N.setNotificationChannelAsync).not.toHaveBeenCalled();
    expect(N.setNotificationHandler).toHaveBeenCalledTimes(1);
  });

  it('never throws when the channel cannot be created', async () => {
    N.setNotificationChannelAsync.mockRejectedValueOnce(new Error('boom') as never);

    await expect(configureReminderPresentation(t)).resolves.toBeUndefined();
  });
});

describe('useReminderPresentation (TG-75)', () => {
  it('configures the handler and the channel as soon as it mounts, with no session needed', async () => {
    await renderHook(() => useReminderPresentation());

    expect(N.setNotificationHandler).toHaveBeenCalledTimes(1);
    expect(N.setNotificationChannelAsync).toHaveBeenCalledTimes(1);
    expect(N.setNotificationChannelAsync.mock.calls[0][1]).toMatchObject({
      name: 'ca:notifications.reminders.channel',
    });
  });

  it('re-applies the channel with the new texts when the language changes', async () => {
    const { rerender } = await renderHook(() => useReminderPresentation());
    N.setNotificationChannelAsync.mockClear();

    mockLanguage.current = 'en';
    await rerender({});

    expect(N.setNotificationChannelAsync).toHaveBeenCalledTimes(1);
    expect(N.setNotificationChannelAsync.mock.calls[0][1]).toMatchObject({
      name: 'en:notifications.reminders.channel',
    });
  });
});
