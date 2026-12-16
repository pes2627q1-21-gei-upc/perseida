import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { AccessibilityInfo, type StyleProp, StyleSheet, Text, type ViewStyle } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { jsonResponse, mockUserProfile } from '../../../../__mocks__/profile';
import i18n from '../../../shared/i18n';
import * as tokenStorage from '../../auth/tokenStorage';
import { AdminShell } from './AdminShell';

// Texts in Catalan, the language of the tests (jest.setup.js).
const TEXT = {
  appName: 'Perseida',
  logout: 'Tanca la sessió',
  content: 'Contingut de la secció',
  back: "Torna a l'inici del panell",
  skip: 'Salta al contingut',
  topBar: 'Barra superior del panell',
  main: 'Contingut del panell',
};

const mockPush = jest.fn();
let mockPathname = '/panel';
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn() }),
  usePathname: () => mockPathname,
}));

beforeEach(() => {
  mockPathname = '/panel';
  mockPush.mockClear();
});

// SecureStore is native: an in-memory map stands in for the device storage (the chosen language).
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 1280, height: 800 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

function renderShell() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <SafeAreaProvider initialMetrics={SAFE_AREA}>
        <AdminShell>
          <Text>{TEXT.content}</Text>
        </AdminShell>
      </SafeAreaProvider>
    </QueryClientProvider>,
  );
}

describe('AdminShell (TG-77 criteri 6)', () => {
  it('shows the name of the app in the top bar', async () => {
    await renderShell();

    expect(screen.getByText(TEXT.appName)).toBeOnTheScreen();
  });

  it('TG-905: the home of the panel has an icon-only sign-out button, out of the top bar', async () => {
    await renderShell();

    expect(screen.getByRole('button', { name: TEXT.logout })).toBeOnTheScreen();
    expect(screen.queryByText(TEXT.logout)).not.toBeOnTheScreen();
    const banner = screen.getByLabelText(TEXT.topBar);
    expect(within(banner).queryByRole('button', { name: TEXT.logout })).not.toBeOnTheScreen();
  });

  it('TG-905: the sign-out button floats at the bottom right of the screen', async () => {
    await renderShell();

    const corner = StyleSheet.flatten(screen.getByTestId('logout-corner').props.style);
    expect(corner).toMatchObject({ position: 'absolute', bottom: expect.any(Number) });
    expect(corner.right).toEqual(expect.any(Number));
    expect(corner.left).toBeUndefined();
    expect(corner.top).toBeUndefined();
  });

  it('draws the content of the section under the bar', async () => {
    await renderShell();

    expect(screen.getByText(TEXT.content)).toBeOnTheScreen();
  });

  it('TG-905: the home of the panel has no way back', async () => {
    await renderShell();

    expect(screen.queryByRole('button', { name: TEXT.back })).not.toBeOnTheScreen();
  });

  it.each(['/panel/users', '/panel/moderation', '/panel/reports', '/panel/supervision'])(
    'TG-905: %s has a button in the top bar that goes back to /panel',
    async (path) => {
      mockPathname = path;
      await renderShell();

      const banner = screen.getByLabelText(TEXT.topBar);
      await fireEvent.press(within(banner).getByRole('button', { name: TEXT.back }));

      expect(mockPush).toHaveBeenCalledWith('/panel');
    },
  );

  it.each(['/panel/users', '/panel/moderation', '/panel/reports', '/panel/supervision'])(
    'TG-937: %s keeps the sign-out button and language menu available',
    async (path) => {
      mockPathname = path;
      await renderShell();

      expect(screen.getByRole('button', { name: TEXT.logout })).toBeOnTheScreen();
      expect(
        within(screen.getByLabelText(TEXT.topBar)).getByRole('button', {
          name: 'Idioma: CA, Català',
        }),
      ).toBeOnTheScreen();
    },
  );

  it('TG-905: the way back shows only the arrow and keeps its name', async () => {
    mockPathname = '/panel/users';
    await renderShell();

    expect(screen.getByRole('button', { name: TEXT.back })).toBeOnTheScreen();
    expect(screen.queryByText(TEXT.back)).not.toBeOnTheScreen();
  });

  describe('accessibility for keyboard and screen readers (WCAG 2.2 AA, TG-77 criteri 8)', () => {
    it('marks the top bar and the page as named regions, so a screen reader can jump to them', async () => {
      await renderShell();

      // A View is not an accessibility element for getByRole: the named region is found by label.
      const banner = screen.getByLabelText(TEXT.topBar);
      const main = screen.getByLabelText(TEXT.main);
      expect(banner).toHaveProp('role', 'banner');
      expect(main).toHaveProp('role', 'main');
      // Focusable from code (the skip link) but out of the tab order.
      expect(main).toHaveProp('tabIndex', -1);
      expect(within(banner).getByText(TEXT.appName)).toBeOnTheScreen();
      expect(within(main).getByText(TEXT.content)).toBeOnTheScreen();
    });

    it('offers a link to skip to the content that moves the focus to the page', async () => {
      const send = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation();
      await renderShell();
      const link = screen.getByRole('link', { name: TEXT.skip });

      // As with the keyboard: Tab reaches the link (it shows up) and then it is pressed.
      await fireEvent(link, 'focus');
      await fireEvent.press(link);

      // The ref is the View instance, not the element a query returns: it is checked by its props.
      expect(send).toHaveBeenCalledTimes(1);
      const [target, event] = send.mock.calls[0] as unknown as [
        { props: { role?: string; accessibilityLabel?: string } },
        string,
      ];
      expect(target.props.role).toBe('main');
      expect(target.props.accessibilityLabel).toBe(TEXT.main);
      expect(event).toBe('focus');
      send.mockRestore();
    });

    it('shows a focus ring on the skip link when the keyboard reaches it', async () => {
      await renderShell();
      const link = screen.getByRole('link', { name: TEXT.skip });
      const ring = () => StyleSheet.flatten(screen.getByTestId('skip-link-ring').props.style);
      const wrapper = () => screen.getByTestId('skip-link-ring');
      // Hidden until the keyboard reaches it, and the pointer goes through it to the bar.
      expect(ring().boxShadow).toBeUndefined();
      expect(ring().opacity).toBe(0);
      expect(wrapper()).toHaveProp('pointerEvents', 'none');

      await fireEvent(link, 'focus');
      expect(ring().boxShadow).toMatch(/^0 0 0 3px #/);
      expect(ring().opacity).toBe(1);
      expect(wrapper()).toHaveProp('pointerEvents', 'auto');

      await fireEvent(link, 'blur');
      expect(ring().boxShadow).toBeUndefined();
      expect(ring().opacity).toBe(0);
      expect(wrapper()).toHaveProp('pointerEvents', 'none');
    });

    it('lets the pointer go through the hidden skip link, so it does not cover the top bar', async () => {
      await renderShell();
      const link = screen.getByRole('link', { name: TEXT.skip });
      const ring = () => screen.getByTestId('skip-link-ring');
      expect(ring()).toHaveProp('pointerEvents', 'none');

      await fireEvent(link, 'focus');
      expect(ring()).toHaveProp('pointerEvents', 'auto');

      await fireEvent(link, 'blur');
      expect(ring()).toHaveProp('pointerEvents', 'none');
    });
  });
});

describe('language selector in the top bar (TG-95 criteri 3)', () => {
  beforeEach(() => {
    jest
      .spyOn(tokenStorage, 'getTokens')
      .mockResolvedValue({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await act(async () => {
      await i18n.changeLanguage('ca');
    });
  });

  it('TG-95 Criteri 3: the top bar has the language menu, with the current language', async () => {
    await renderShell();

    const banner = screen.getByLabelText(TEXT.topBar);
    const menu = within(banner).getByRole('button', { name: 'Idioma: CA, Català' });
    expect(menu).toBeCollapsed();
  });

  it('TG-95 Criteri 3: choosing English from the top bar turns the panel into English at once and saves it', async () => {
    const fetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () =>
        jsonResponse({ ...mockUserProfile, preferred_language: 'en' }),
      );
    await renderShell();
    const banner = screen.getByLabelText(TEXT.topBar);

    await fireEvent.press(within(banner).getByRole('button', { name: 'Idioma: CA, Català' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'English' }));

    // No reload: the bar, the skip link and the sign-out button are already in English.
    expect(i18n.language).toBe('en');
    expect(screen.getByLabelText('Panel top bar')).toBeOnTheScreen();
    expect(screen.getByRole('link', { name: 'Skip to content' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Language: EN, English' })).toBeOnTheScreen();
    expect(screen.queryByText(TEXT.skip)).not.toBeOnTheScreen();
    // The choice goes to the account, as in the app (TG-92).
    await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
    const request = fetchSpy.mock.calls[0][0] as Request;
    expect(request.method).toBe('PATCH');
    await expect(request.json()).resolves.toEqual({ preferred_language: 'en' });
  });
});

describe('the language list of the top bar is not cut (TG-95 criteri 3)', () => {
  beforeEach(() => {
    jest
      .spyOn(tokenStorage, 'getTokens')
      .mockResolvedValue({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('TG-95 Criteri 3: no view between the open list and the bar hides what overflows', async () => {
    await renderShell();
    const banner = screen.getByLabelText(TEXT.topBar);
    await fireEvent.press(within(banner).getByRole('button', { name: 'Idioma: CA, Català' }));

    const list = within(banner).getByLabelText('Idioma');
    const clipping: string[] = [];
    for (let node = list.parent; node && node !== banner; node = node.parent) {
      const style = StyleSheet.flatten(node.props.style as StyleProp<ViewStyle>);
      if (style?.overflow === 'hidden') clipping.push(String(node.type));
    }

    expect(clipping).toEqual([]);
  });
});
