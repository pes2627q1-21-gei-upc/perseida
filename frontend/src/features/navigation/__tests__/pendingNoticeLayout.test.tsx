import { act, fireEvent, screen } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import { Text } from 'react-native';

import { currentUserProviders } from '../../../../__mocks__/currentUser';
import AppLayout from '../../../app/(app)/_layout';
import i18n from '../../../shared/i18n';
import { wipeOfflineDb } from '../../../shared/offline/db';
import { enqueue, registerExecutor } from '../../../shared/offline/outbox';
import * as refreshTokenModule from '../../auth/api/refreshToken';
import * as tokenStorage from '../../auth/tokenStorage';

// TG-66 #794 (PR 5b): the (app) layout tells the signed-in person what waits in her outbox.
jest.mock('../../auth/hooks/useCurrentUser', () => ({
  ...jest.requireActual('../../auth/hooks/useCurrentUser'),
  useCurrentUser: () => ({ data: { id: 'u1' } }),
}));

const stub = (name: string) =>
  function StubScreen() {
    return <Text>{name}</Text>;
  };

afterEach(async () => {
  jest.restoreAllMocks();
  await wipeOfflineDb();
});

describe('(app) layout and the pending operations (TG-66 #794)', () => {
  it('shows the notice with the operations of the person, which opens /pending', async () => {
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
    // A kind that cannot be sent now stays pending whatever the drain does.
    registerExecutor('demo.write', {
      send: async () => undefined,
      invalidates: () => [],
      canSend: () => false,
    });
    await enqueue('u1', { kind: 'demo.write', resourceKey: 'a', payload: {} });
    await enqueue('u2', { kind: 'demo.write', resourceKey: 'b', payload: {} });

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
        '(app)/pending': stub('pending-route'),
        login: stub('login-route'),
      },
      { initialUrl: '/', wrapper: currentUserProviders().wrapper },
    );
    await screen.findByText('home-route');
    await act(async () => undefined);

    const text = i18n.t('offline.pending.noticePending', { count: 1 });
    expect(screen.getByTestId('pending-notice-status')).toHaveTextContent(text);
    await fireEvent.press(await screen.findByRole('button', { name: 'Veure els pendents' }));

    expect(await screen.findByText('pending-route')).toBeOnTheScreen();
  });
});
