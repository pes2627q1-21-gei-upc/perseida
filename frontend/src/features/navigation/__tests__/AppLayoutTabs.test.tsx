import { act, render, waitFor } from '@testing-library/react-native';
import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import AppLayout from '../../../app/(app)/_layout';
import * as refreshTokenModule from '../../auth/api/refreshToken';
import * as tokenStorage from '../../auth/tokenStorage';
import i18n from '../../../shared/i18n';
import { colors, touch, typography } from '../../../shared/theme';
import { currentUserProviders } from '../../../../__mocks__/currentUser';

const dia = colors.dia;

const mockColorScheme = jest.fn(() => 'light');
jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({
  __esModule: true,
  default: () => mockColorScheme(),
}));

const mockTabsScreens: { name: string; options: Record<string, unknown> }[] = [];
const mockScreenOptions = jest.fn();

jest.mock('expo-router', () => {
  const MockTabs = Object.assign(
    ({ children, screenOptions }: { children: React.ReactNode; screenOptions?: unknown }) => {
      mockScreenOptions(screenOptions);
      return <>{children}</>;
    },
    {
      Screen: ({ name, options }: { name: string; options: Record<string, unknown> }) => {
        mockTabsScreens.push({ name, options });
        return null;
      },
    },
  );

  return {
    useRouter: () => ({ replace: jest.fn() }),
    // The layout may read where the person is (e.g. to hide the bar in a chat room, TG-469):
    // here, the home tab.
    useSegments: () => ['(app)'],
    Tabs: MockTabs,
    Stack: () => null,
  };
});

// expo-router puts a SafeAreaProvider above every layout; the tests do it by hand.
function renderLayout({ bottom = 0 } = {}) {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 360, height: 640 },
        insets: { top: 0, left: 0, right: 0, bottom },
      }}
    >
      <AppLayout />
    </SafeAreaProvider>,
    // The account cannot be read, so its language does not replace the one of the test.
    { wrapper: currentUserProviders(null).wrapper },
  );
}

describe('AppLayout Tab Navigation Structure (TG-385 #388)', () => {
  const validTokens = {
    accessToken: 'valid-acc',
    refreshToken: 'valid-ref',
  };

  beforeEach(() => {
    mockTabsScreens.length = 0;
    mockScreenOptions.mockClear();
    jest.spyOn(tokenStorage, 'getTokens').mockResolvedValue(validTokens);
    jest.spyOn(refreshTokenModule, 'refreshSession').mockResolvedValue({
      access_token: 'new-acc',
      refresh_token: 'new-ref',
      token_type: 'bearer',
      expires_in: 900,
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    mockColorScheme.mockReturnValue('light');
  });

  it('renders a 5-tab navigation structure when authenticated', async () => {
    await act(async () => {
      renderLayout();
    });

    await waitFor(() => {
      const renderedTabNames = mockTabsScreens.map((s) => s.name);
      expect(renderedTabNames).toContain('index');
      expect(renderedTabNames).toContain('events/index');
      expect(renderedTabNames).toContain('chat');
      expect(renderedTabNames).toContain('gamification');
      expect(renderedTabNames).toContain('profile');
    });
  });

  it('hides sub-routes (map and apod) from the tab bar without removing them from the router', async () => {
    await act(async () => {
      renderLayout();
    });

    await waitFor(() => {
      for (const name of ['map', 'apod']) {
        const screenOptions = mockTabsScreens.find((s) => s.name === name)?.options;
        expect(screenOptions).toBeDefined();
        // `href: null` would make expo-router 58 drop the route (see hiddenRoutes.test.tsx).
        expect(screenOptions).not.toHaveProperty('href');
        expect((screenOptions?.tabBarButton as () => unknown)()).toBeNull();
        // Without it the empty item keeps its flex: 1 slot and leaves a gap on the right.
        expect(screenOptions?.tabBarItemStyle).toEqual({ display: 'none' });
        expect(screenOptions?.tabBarStyle).toEqual({ display: 'none' });
      }
    });
  });

  it('configures tab bar styling with Frutiger Cosmo theme tokens', async () => {
    await act(async () => {
      renderLayout();
    });

    await waitFor(() => {
      const options = mockScreenOptions.mock.calls.at(-1)?.[0];
      expect(options?.headerShown).toBe(false);
      expect(options?.tabBarActiveTintColor).toBe(dia.brand);
      expect(options?.tabBarInactiveTintColor).toBe(dia.text.secondary);
    });
  });

  it('labels the tabs with the caption type of the theme, not a smaller ad hoc size (TG-385 criteri 5)', async () => {
    await act(async () => {
      renderLayout();
    });

    await waitFor(() =>
      expect(mockScreenOptions.mock.calls.at(-1)?.[0].tabBarLabelStyle).toEqual(typography.caption),
    );
  });

  it('gives every tab a touch target of at least 48 dp, also in compact landscape (TG-385 #520)', async () => {
    await act(async () => {
      renderLayout();
    });

    await waitFor(() => {
      const options = mockScreenOptions.mock.calls[0]?.[0];
      expect(options?.tabBarItemStyle?.minHeight).toBeGreaterThanOrEqual(touch.min);
    });
  });

  it('keeps the labels below the icons, so a narrow or landscape bar does not cut them (TG-385 #520)', async () => {
    await act(async () => {
      renderLayout();
    });

    await waitFor(() =>
      expect(mockScreenOptions.mock.calls.at(-1)?.[0].tabBarLabelPosition).toBe('below-icon'),
    );
  });

  it('makes the bar tall enough for a 48 dp target, its caption label and the bottom safe area (TG-385 #520)', async () => {
    await act(async () => {
      renderLayout({ bottom: 34 });
    });

    await waitFor(() =>
      expect(mockScreenOptions.mock.calls.at(-1)?.[0].tabBarStyle.height).toBe(
        touch.min + typography.caption.lineHeight + 34,
      ),
    );
  });

  it('labels every tab for screen readers with its translated title (TG-385 #520)', async () => {
    await act(async () => {
      renderLayout();
    });

    await waitFor(() => {
      const labels = mockTabsScreens
        .filter((s) => !s.options.tabBarButton)
        .map((s) => s.options.tabBarAccessibilityLabel);
      expect(labels).toEqual([
        'Inici',
        'Agenda, Esdeveniments',
        'Xat',
        'Fites, Gamificació',
        'Perfil',
      ]);
    });
  });

  describe('visible label and accessible name of each tab, in each language (TG-469)', () => {
    // At 360 px the long titles do not fit under the icon: «Esdeveniments» and «Gamificació»
    // have a short visible label; the accessible name starts with it and adds the long one, and
    // the screen title stays long. When both are the same word it is not repeated.
    const mainTabs = () => mockTabsScreens.filter((s) => !s.options.tabBarButton);

    afterEach(async () => {
      await act(() => i18n.changeLanguage('ca'));
    });

    it.each([
      [
        'ca',
        ['Inici', 'Agenda', 'Xat', 'Fites', 'Perfil'],
        ['Inici', 'Agenda, Esdeveniments', 'Xat', 'Fites, Gamificació', 'Perfil'],
        ['Inici', 'Esdeveniments', 'Xat', 'Gamificació', 'Perfil'],
      ],
      [
        'es',
        ['Inicio', 'Eventos', 'Chat', 'Logros', 'Perfil'],
        ['Inicio', 'Eventos', 'Chat', 'Logros, Gamificación', 'Perfil'],
        ['Inicio', 'Eventos', 'Chat', 'Gamificación', 'Perfil'],
      ],
      [
        'en',
        ['Home', 'Events', 'Chat', 'Awards', 'Profile'],
        ['Home', 'Events', 'Chat', 'Awards, Gamification', 'Profile'],
        ['Home', 'Events', 'Chat', 'Gamification', 'Profile'],
      ],
    ])(
      'in %s the accessible name starts with the visible label and adds the long name (WCAG 2.5.3); the title stays long',
      async (language, visible, accessible, titles) => {
        await act(() => i18n.changeLanguage(language));
        await act(async () => {
          renderLayout();
        });

        await waitFor(() => expect(mainTabs()).toHaveLength(5));
        expect(mainTabs().map((s) => s.options.tabBarLabel)).toEqual(visible);
        expect(mainTabs().map((s) => s.options.tabBarAccessibilityLabel)).toEqual(accessible);
        expect(mainTabs().map((s) => s.options.title)).toEqual(titles);
      },
    );
  });

  it('draws the tab bar as blurred glass, light by day (TG-385 criteri 5)', async () => {
    await act(async () => {
      renderLayout();
    });

    await waitFor(() => expect(mockScreenOptions).toHaveBeenCalled());
    const options = mockScreenOptions.mock.calls.at(-1)?.[0];
    expect(options.tabBarStyle.backgroundColor).toBe(dia.surface.glass);
    expect(options.tabBarBackground().props.tint).toBe('light');
  });

  it('draws the tab bar as dark blurred glass at night (TG-385 criteri 5)', async () => {
    mockColorScheme.mockReturnValue('dark');
    await act(async () => {
      renderLayout();
    });

    await waitFor(() => expect(mockScreenOptions).toHaveBeenCalled());
    const options = mockScreenOptions.mock.calls.at(-1)?.[0];
    expect(options.tabBarStyle.backgroundColor).toBe(colors.nit.surface.glass);
    expect(options.tabBarBackground().props.tint).toBe('dark');
  });

  it('draws solid glass without blur with «Reduce transparency» (TG-385 criteri 5)', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceTransparencyEnabled').mockResolvedValue(true);
    await act(async () => {
      renderLayout();
    });

    await waitFor(() =>
      expect(mockScreenOptions.mock.calls.at(-1)?.[0].tabBarStyle.backgroundColor).toBe(
        dia.surface.glassSolid,
      ),
    );
    expect(mockScreenOptions.mock.calls.at(-1)?.[0].tabBarBackground()).toBeNull();
  });

  it('fills the icon of the focused tab and keeps the others regular (TG-385 criteri 5)', async () => {
    await act(async () => {
      renderLayout();
    });

    await waitFor(() => expect(mockTabsScreens.some((s) => s.name === 'index')).toBe(true));
    const tabBarIcon = mockTabsScreens.find((s) => s.name === 'index')?.options
      .tabBarIcon as (props: {
      color: unknown;
      focused: boolean;
      size?: number;
    }) => React.ReactElement<{ size: number; color: string; weight: string }>;

    expect(tabBarIcon({ color: '#123456', focused: true, size: 20 }).props).toMatchObject({
      size: 20,
      color: '#123456',
      weight: 'fill',
    });
    expect(tabBarIcon({ color: undefined, focused: false }).props).toMatchObject({
      size: 24,
      color: dia.brand,
      weight: 'regular',
    });
  });
});
