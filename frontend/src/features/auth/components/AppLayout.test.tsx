import { act, render, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import AppLayout, { SESSION_REFRESH_INTERVAL_MS } from '../../../app/(app)/_layout';
import * as startupLanguage from '../../language/hooks/useStartupLanguage';
import * as refreshTokenModule from '../api/refreshToken';
import * as tokenStorage from '../tokenStorage';
import { currentUserProviders } from '../../../../__mocks__/currentUser';
import { mockUserProfile } from '../../../../__mocks__/profile';
import { currentUserKeys } from '../hooks/useCurrentUser';

const mockReplace = jest.fn();
const mockRouter = { replace: mockReplace };
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  // The layout reads where the person is (to hide the bar in a chat room, TG-469): the home tab.
  useSegments: () => ['(app)'],
  Stack: () => null,
  Tabs: Object.assign(({ children }: { children?: React.ReactNode }) => children ?? null, {
    Screen: () => null,
  }),
}));

// expo-router puts a SafeAreaProvider above every layout; the tab bar height reads its insets.
const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const renderLayout = () =>
  render(
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <AppLayout />
    </SafeAreaProvider>,
    { wrapper: currentUserProviders().wrapper },
  );

describe('AppLayout Route Guard & Session Renewal (TG-43 #233)', () => {
  const validTokens = {
    accessToken: 'valid-acc',
    refreshToken: 'valid-ref',
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('redirects unauthenticated users to /login without calling refreshSession', async () => {
    const refreshSpy = jest.spyOn(refreshTokenModule, 'refreshSession');
    jest.spyOn(tokenStorage, 'getTokens').mockResolvedValue(null);

    await act(async () => {
      renderLayout();
    });

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/login');
    });
    expect(refreshSpy).not.toHaveBeenCalled();
  });

  it('renews session on startup and allows access when valid tokens exist', async () => {
    const refreshSpy = jest.spyOn(refreshTokenModule, 'refreshSession').mockResolvedValue({
      access_token: 'new-acc',
      refresh_token: 'new-ref',
      token_type: 'bearer',
      expires_in: 900,
    });
    jest.spyOn(tokenStorage, 'getTokens').mockResolvedValue(validTokens);

    await act(async () => {
      renderLayout();
    });

    await waitFor(() => {
      expect(refreshSpy).toHaveBeenCalledTimes(1);
      expect(mockReplace).not.toHaveBeenCalled();
    });
  });

  it('TG-92 Criteri 5: applies the language of the account only once the session is confirmed', async () => {
    const languageSpy = jest.spyOn(startupLanguage, 'useStartupLanguage').mockImplementation();
    jest.spyOn(refreshTokenModule, 'refreshSession').mockResolvedValue(null);
    jest.spyOn(tokenStorage, 'getTokens').mockResolvedValue(validTokens);

    await act(async () => {
      renderLayout();
    });

    await waitFor(() => expect(languageSpy).toHaveBeenLastCalledWith(true));
    expect(languageSpy).toHaveBeenCalledWith(false);
  });

  it('redirects to /login when session renewal detects an expired or revoked session (401)', async () => {
    let hasTokens = true;
    jest.spyOn(refreshTokenModule, 'refreshSession').mockImplementation(async () => {
      hasTokens = false;
      return null;
    });
    jest
      .spyOn(tokenStorage, 'getTokens')
      .mockImplementation(async () => (hasTokens ? validTokens : null));

    await act(async () => {
      renderLayout();
    });

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/login');
    });
  });

  it('allows access and does not redirect when renewal encounters network failure (offline mode)', async () => {
    // Network failure: refreshSession returns null but tokens remain in storage
    const refreshSpy = jest.spyOn(refreshTokenModule, 'refreshSession').mockResolvedValue(null);
    jest.spyOn(tokenStorage, 'getTokens').mockResolvedValue(validTokens);

    await act(async () => {
      renderLayout();
    });

    await waitFor(() => {
      expect(refreshSpy).toHaveBeenCalledTimes(1);
      expect(mockReplace).not.toHaveBeenCalled();
    });
  });

  it('periodically renews tokens while inside the app', async () => {
    jest.useFakeTimers();
    const refreshSpy = jest.spyOn(refreshTokenModule, 'refreshSession').mockResolvedValue({
      access_token: 'new-acc',
      refresh_token: 'new-ref',
      token_type: 'bearer',
      expires_in: 900,
    });
    jest.spyOn(tokenStorage, 'getTokens').mockResolvedValue(validTokens);

    await act(async () => {
      renderLayout();
    });

    expect(refreshSpy).toHaveBeenCalledTimes(1);

    // Fast-forward 14 minutes
    await act(async () => {
      jest.advanceTimersByTime(SESSION_REFRESH_INTERVAL_MS);
    });

    expect(refreshSpy).toHaveBeenCalledTimes(2);
  });

  it('TG-536 keeps a valid session when periodic renewal rejects', async () => {
    jest.useFakeTimers();
    jest.spyOn(tokenStorage, 'getTokens').mockResolvedValue(validTokens);
    const refresh = jest
      .spyOn(refreshTokenModule, 'refreshSession')
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error('transient failure'));
    await act(async () => {
      renderLayout();
    });
    await act(async () => {
      jest.advanceTimersByTime(SESSION_REFRESH_INTERVAL_MS);
    });
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('TG-536 does not redirect after unmount while checking restored tokens', async () => {
    let finish!: (value: null) => void;
    jest
      .spyOn(tokenStorage, 'getTokens')
      .mockResolvedValueOnce(validTokens)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      );
    jest.spyOn(refreshTokenModule, 'refreshSession').mockResolvedValue(null);
    const view = await renderLayout();
    await act(async () => {});
    await view.unmount();
    await act(async () => {
      finish(null);
    });
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it.each(['initial read', 'final read'])(
    'TG-536 catches periodic %s failure and retains the session',
    async (failedRead) => {
      jest.useFakeTimers();
      const getTokens = jest.spyOn(tokenStorage, 'getTokens').mockResolvedValue(validTokens);
      jest.spyOn(refreshTokenModule, 'refreshSession').mockResolvedValue(null);
      await act(async () => {
        renderLayout();
      });
      if (failedRead === 'final read') getTokens.mockResolvedValueOnce(validTokens);
      getTokens.mockRejectedValueOnce(new Error('storage'));
      await act(async () => {
        jest.advanceTimersByTime(SESSION_REFRESH_INTERVAL_MS);
      });
      expect(mockReplace).not.toHaveBeenCalled();
    },
  );

  it('TG-536 redirects on periodic revoked session', async () => {
    jest.useFakeTimers();
    const getTokens = jest.spyOn(tokenStorage, 'getTokens').mockResolvedValue(validTokens);
    jest.spyOn(refreshTokenModule, 'refreshSession').mockResolvedValue(null);
    await act(async () => {
      renderLayout();
    });
    getTokens.mockResolvedValueOnce(validTokens).mockResolvedValueOnce(null);
    await act(async () => {
      jest.advanceTimersByTime(SESSION_REFRESH_INTERVAL_MS);
    });
    expect(mockReplace).toHaveBeenCalledWith('/login');
  });

  it('TG-536 does not redirect after unmount during periodic final token read', async () => {
    jest.useFakeTimers();
    const getTokens = jest.spyOn(tokenStorage, 'getTokens').mockResolvedValue(validTokens);
    jest.spyOn(refreshTokenModule, 'refreshSession').mockResolvedValue(null);
    const view = await renderLayout();
    await act(async () => {});
    let finish!: (value: null) => void;
    getTokens.mockResolvedValueOnce(validTokens).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    await act(async () => {
      jest.advanceTimersByTime(SESSION_REFRESH_INTERVAL_MS);
    });
    await view.unmount();
    await act(async () => {
      finish(null);
    });
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('redirects to /login if getTokens rejects with an unhandled storage failure', async () => {
    jest.spyOn(tokenStorage, 'getTokens').mockRejectedValueOnce(new Error('Storage failure'));

    await act(async () => {
      renderLayout();
    });

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/login');
    });
  });
});

describe('AppLayout and the signed-in person (TG-66)', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('reads the person with the QueryClient of its provider, once the session is ready', async () => {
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
    const { client, wrapper } = currentUserProviders();

    await act(async () => {
      render(
        <SafeAreaProvider initialMetrics={SAFE_AREA}>
          <AppLayout />
        </SafeAreaProvider>,
        { wrapper },
      );
    });

    await waitFor(() => expect(client.getQueryData(currentUserKeys.me())).toEqual(mockUserProfile));
  });
});
