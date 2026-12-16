/**
 * TG-62 (PR 4b): the (app) layout holds the quick card of a user, so any name in the app can
 * open it. Only that it wraps the app is checked here, not how it looks.
 */
import { render, screen, waitFor, within } from '@testing-library/react-native';
import React from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { currentUserProviders } from '../../../../__mocks__/currentUser';
import AppLayout from '../../../app/(app)/_layout';
import * as refreshTokenModule from '../../auth/api/refreshToken';
import * as tokenStorage from '../../auth/tokenStorage';

jest.mock('expo-router', () => {
  const MockTabs = Object.assign(
    ({ children }: { children: React.ReactNode }) => {
      const { View: MockView } = jest.requireActual<typeof import('react-native')>('react-native');
      return <MockView testID="app-tabs">{children}</MockView>;
    },
    { Screen: () => null },
  );
  return {
    useRouter: () => ({ replace: jest.fn() }),
    useSegments: () => ['(app)'],
    Tabs: MockTabs,
    Stack: () => null,
  };
});
jest.mock('../../follows/components/UserQuickCardProvider', () => {
  const { View: MockView } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    UserQuickCardProvider: ({ children }: { children: React.ReactNode }) => (
      <MockView testID="quick-card-provider">{children}</MockView>
    ),
    useUserQuickCard: () => ({ openUserCard: jest.fn() }),
  };
});

describe('AppLayout holds the quick card of a user (TG-62)', () => {
  beforeEach(() => {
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
  });

  afterEach(() => jest.restoreAllMocks());

  it('wraps the tabs of the app in the provider, once the session is ready', async () => {
    await render(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 360, height: 640 },
          insets: { top: 0, left: 0, right: 0, bottom: 0 },
        }}
      >
        <AppLayout />
      </SafeAreaProvider>,
      { wrapper: currentUserProviders(null).wrapper },
    );

    await waitFor(() => expect(screen.getByTestId('app-tabs')).toBeOnTheScreen());
    expect(
      within(screen.getByTestId('quick-card-provider')).getByTestId('app-tabs'),
    ).toBeOnTheScreen();
  });

  it('has no provider before the session is ready: nothing of the app is shown', async () => {
    jest.spyOn(tokenStorage, 'getTokens').mockResolvedValue(null);

    await render(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 360, height: 640 },
          insets: { top: 0, left: 0, right: 0, bottom: 0 },
        }}
      >
        <AppLayout />
      </SafeAreaProvider>,
      { wrapper: currentUserProviders(null).wrapper },
    );

    expect(screen.queryByTestId('quick-card-provider')).toBeNull();
  });
});
