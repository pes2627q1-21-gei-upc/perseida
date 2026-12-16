import { act, screen } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import { Text } from 'react-native';

import AppLayout from '../../../app/(app)/_layout';
import i18n from '../../../shared/i18n';
import * as refreshTokenModule from '../../auth/api/refreshToken';
import * as tokenStorage from '../../auth/tokenStorage';
import { currentUserProviders } from '../../../../__mocks__/currentUser';

// TG-66 #789 (criteri 1): the (app) layout tells the person when the app is offline.

type NetworkState = { isConnected?: boolean; isInternetReachable?: boolean };
const network = jest.requireMock('expo-network') as {
  setNetworkState: (state: NetworkState) => void;
};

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
  network.setNetworkState({});
});

describe('(app) layout and the offline banner (TG-66 #789)', () => {
  it('shows the banner over the screens while offline and hides it when the connection is back', async () => {
    network.setNetworkState({ isConnected: false, isInternetReachable: false });

    await renderApp();

    expect(screen.getByText(i18n.t('offline.banner'))).toBeOnTheScreen();
    expect(screen.getByText('home-route')).toBeOnTheScreen();

    await act(async () =>
      network.setNetworkState({ isConnected: true, isInternetReachable: true }),
    );

    expect(screen.queryByText(i18n.t('offline.banner'))).toBeNull();
  });

  it('shows no banner while online', async () => {
    network.setNetworkState({ isConnected: true, isInternetReachable: true });

    await renderApp();

    expect(screen.queryByText(i18n.t('offline.banner'))).toBeNull();
  });
});
