import { screen } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import { Text } from 'react-native';

import AppLayout from '../../../app/(app)/_layout';
import { useOutboxSync } from '../../../shared/offline/useOutboxSync';
import * as refreshTokenModule from '../../auth/api/refreshToken';
import { useCurrentUser } from '../../auth/hooks/useCurrentUser';
import * as tokenStorage from '../../auth/tokenStorage';
import { currentUserProviders } from '../../../../__mocks__/currentUser';

// TG-66 #790 (criteri 3): the (app) layout drains the outbox of the signed-in person, and only
// once the session guard is ready.
jest.mock('../../../shared/offline/useOutboxSync', () => ({ useOutboxSync: jest.fn() }));
jest.mock('../../auth/hooks/useCurrentUser', () => ({
  ...jest.requireActual('../../auth/hooks/useCurrentUser'),
  useCurrentUser: jest.fn(() => ({ data: { id: 'u1' } })),
}));

const mockedSync = useOutboxSync as jest.MockedFunction<typeof useOutboxSync>;
const mockedUser = useCurrentUser as jest.Mock;

const stub = (name: string) =>
  function StubScreen() {
    return <Text>{name}</Text>;
  };

afterEach(() => {
  jest.restoreAllMocks();
  mockedSync.mockClear();
});

describe('(app) layout and the outbox (TG-66 #790)', () => {
  it('starts the sync with the id of the signed-in person once the session is ready', async () => {
    let ready = false;
    jest.spyOn(tokenStorage, 'getTokens').mockResolvedValue({
      accessToken: 'valid-acc',
      refreshToken: 'valid-ref',
    });
    jest.spyOn(refreshTokenModule, 'refreshSession').mockImplementation(async () => {
      ready = true;
      return { access_token: 'a', refresh_token: 'r', token_type: 'bearer', expires_in: 900 };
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

    expect(ready).toBe(true);
    expect(mockedUser).toHaveBeenCalled();
    const users = mockedSync.mock.calls.map(([userId]) => userId);
    expect(users[users.length - 1]).toBe('u1');
    // Before the guard, no drain: the first calls (if any) carry no person.
    expect(users.slice(0, users.indexOf('u1'))).toEqual(
      users.slice(0, users.indexOf('u1')).map(() => undefined),
    );
    expect(users.indexOf('u1')).toBeGreaterThan(0);
  });
});
