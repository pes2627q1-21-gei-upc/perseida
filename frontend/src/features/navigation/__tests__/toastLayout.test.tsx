import { act, screen } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import { Text } from 'react-native';

import AppLayout from '../../../app/(app)/_layout';
import { showToast } from '../../../shared/ui/Toast';
import * as refreshTokenModule from '../../auth/api/refreshToken';
import * as tokenStorage from '../../auth/tokenStorage';
import { currentUserProviders } from '../../../../__mocks__/currentUser';

// TG-66: the (app) layout hosts the toast, so a hook can say a write was kept from any screen.

const stub = (name: string) =>
  function StubScreen() {
    return <Text>{name}</Text>;
  };

async function renderApp() {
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
}

afterEach(() => {
  jest.restoreAllMocks();
});

describe('(app) layout and the toast (TG-66)', () => {
  it('shows over the screens the toast asked for with showToast', async () => {
    await renderApp();

    await act(async () => {
      showToast('Desat per a més tard');
    });

    expect(screen.getByText('Desat per a més tard')).toBeOnTheScreen();
    expect(screen.getByText('home-route')).toBeOnTheScreen();
  });
});
