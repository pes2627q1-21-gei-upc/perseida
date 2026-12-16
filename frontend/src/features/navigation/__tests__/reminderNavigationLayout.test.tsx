import { screen } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import { Text } from 'react-native';

import AppLayout from '../../../app/(app)/_layout';
import * as refreshTokenModule from '../../auth/api/refreshToken';
import * as tokenStorage from '../../auth/tokenStorage';
import { useReminderNavigation } from '../../notifications/hooks/useReminderNavigation';
import { useReminderPresentation } from '../../notifications/reminderPresentation';
import { currentUserProviders } from '../../../../__mocks__/currentUser';

// TG-75 (task TG-776): a reminder tap must not navigate before the session guard is ready.
jest.mock('../../notifications/hooks/useReminderNavigation', () => ({
  useReminderNavigation: jest.fn(),
}));

// The channel and the handler do not wait for the session: they live in the root layout.
jest.mock('../../notifications/reminderPresentation', () => ({
  useReminderPresentation: jest.fn(),
}));

const stub = (name: string) =>
  function StubScreen() {
    return <Text>{name}</Text>;
  };

const mockedHook = useReminderNavigation as jest.MockedFunction<typeof useReminderNavigation>;

const mockedPresentation = useReminderPresentation as jest.MockedFunction<
  typeof useReminderPresentation
>;

afterEach(() => {
  mockedPresentation.mockClear();
  jest.restoreAllMocks();
  mockedHook.mockClear();
});

describe('(app) layout and the reminder navigation (TG-75)', () => {
  it('enables the navigation only after the session guard is ready', async () => {
    jest.spyOn(tokenStorage, 'getTokens').mockResolvedValue({
      accessToken: 'valid-acc',
      refreshToken: 'valid-ref',
    });
    jest.spyOn(refreshTokenModule, 'refreshSession').mockResolvedValue({
      access_token: 'new-acc',
      refresh_token: 'new-ref',
      token_type: 'bearer',
      expires_in: 900,
    });

    await renderRouter(
      {
        '(app)/_layout': AppLayout,
        '(app)/index': stub('home-route'),
        '(app)/events': stub('events-route'),
        '(app)/chat/index': stub('chat-route'),
        '(app)/gamification': stub('gamification-route'),
        '(app)/profile': stub('profile-route'),
        '(app)/map': stub('map-route'),
        '(app)/apod': stub('apod-route'),
        login: stub('login-route'),
      },
      { initialUrl: '/', wrapper: currentUserProviders().wrapper },
    );
    await screen.findByText('home-route');

    // The presentation is not applied here: the root layout owns it, whatever the session.
    expect(mockedPresentation).not.toHaveBeenCalled();

    const args = mockedHook.mock.calls.map(([enabled]) => enabled);
    expect(args.length).toBeGreaterThan(0);
    expect(args[0]).toBe(false);
    expect(args[args.length - 1]).toBe(true);
    // Once enabled it never goes back to false while the session lives.
    expect(args.indexOf(true)).toBeGreaterThan(0);
    expect(args.slice(args.indexOf(true)).every(Boolean)).toBe(true);
  });
});
