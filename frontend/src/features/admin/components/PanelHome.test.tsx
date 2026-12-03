import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { colors } from '../../../shared/theme';
import type { PanelSection } from '../panelSections';
import { PANEL_SECTIONS } from '../panelSections';
import { PanelHome } from './PanelHome';

// Texts in Catalan, the language of the tests (jest.setup.js).
const WELCOME = "Benvinguda al panell d'administració de Perseida";

// Each BlurView is a View with a test id, so the test can count them (RNTL 14 has no UNSAFE_*).
jest.mock('expo-blur', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    BlurView: (props: object) => createElement(View, { ...props, testID: 'blur-view' }),
  };
});

// Who is signed in decides the cards (TG-78 TG-691): AdminGate has already loaded the user.
let mockUser: { role: 'user' | 'moderator' | 'admin' } | undefined;
jest.mock('../../auth/hooks/useCurrentUser', () => ({
  useCurrentUser: () => ({ data: mockUser }),
}));

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 1280, height: 800 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

function renderHome(sections?: readonly PanelSection[]) {
  return render(
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <PanelHome sections={sections} />
    </SafeAreaProvider>,
  );
}

beforeEach(() => {
  mockUser = { role: 'admin' };
});

afterEach(() => jest.clearAllMocks());

describe('PanelHome (TG-77 criteri 6)', () => {
  it('welcomes the person with the screen heading', async () => {
    await renderHome();

    expect(screen.getByRole('header', { name: WELCOME })).toBeOnTheScreen();
  });

  // TG-80: the reports queue is the first section of the panel; TG-79 adds supervision and TG-78
  // users, for admins only.
  it('registers the reports section of TG-80', () => {
    expect(PANEL_SECTIONS).toContainEqual({
      href: '/panel/reports',
      titleKey: 'admin.reports.title',
    });
  });

  it('registers the supervision section of TG-79', () => {
    expect(PANEL_SECTIONS).toContainEqual({
      href: '/panel/supervision',
      titleKey: 'admin.supervision.title',
    });
  });

  it('registers the users section of TG-78 in PANEL_SECTIONS, for admins only', async () => {
    expect(PANEL_SECTIONS).toContainEqual({
      href: '/panel/users',
      titleKey: 'admin.users.title',
      roles: ['admin'],
    });
  });

  it('shows the card «Denúncies» that opens the reports queue (TG-80 criteri 5)', async () => {
    await renderHome();

    expect(screen.getByRole('link', { name: 'Denúncies' })).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('link', { name: 'Denúncies' }));

    expect(mockPush).toHaveBeenCalledWith('/panel/reports');
  });

  it('shows the card «Supervisió» that opens the supervision section (TG-79)', async () => {
    await renderHome();

    await fireEvent.press(screen.getByRole('link', { name: 'Supervisió' }));

    expect(mockPush).toHaveBeenCalledWith('/panel/supervision');
  });

  it('shows an admin the «Usuaris» card, as a link', async () => {
    await renderHome();

    expect(screen.getByRole('link', { name: 'Usuaris' })).toBeOnTheScreen();
  });

  it('opens the users page from the «Usuaris» card', async () => {
    await renderHome();

    await fireEvent.press(screen.getByRole('link', { name: 'Usuaris' }));

    expect(mockPush).toHaveBeenCalledWith('/panel/users');
  });

  it('shows a moderator the reports and supervision cards but no «Usuaris» card (admins only)', async () => {
    mockUser = { role: 'moderator' };

    await renderHome();

    expect(screen.getByRole('header', { name: WELCOME })).toBeOnTheScreen();
    expect(screen.getByRole('link', { name: 'Denúncies' })).toBeOnTheScreen();
    expect(screen.getByRole('link', { name: 'Supervisió' })).toBeOnTheScreen();
    expect(screen.queryByRole('link', { name: 'Usuaris' })).not.toBeOnTheScreen();
  });

  it('shows no card while the signed-in user is not loaded', async () => {
    mockUser = undefined;

    await renderHome();

    expect(screen.getByRole('header', { name: WELCOME })).toBeOnTheScreen();
    expect(screen.queryAllByRole('link')).toHaveLength(0);
  });

  describe('with sections registered by other user stories', () => {
    // A stand-in entry: the title key is any existing key (it reads «Sense accés»).
    const SECTIONS: PanelSection[] = [
      { href: '/panel/prova', titleKey: 'admin.noAccess.title' },
      { href: '/panel/altra', titleKey: 'auth.logout' },
    ];

    it('shows one card per section, as a link with the name of the section', async () => {
      await renderHome(SECTIONS);

      expect(screen.getAllByRole('link')).toHaveLength(2);
      expect(screen.getByRole('link', { name: 'Sense accés' })).toBeOnTheScreen();
      expect(screen.getByRole('link', { name: 'Tanca la sessió' })).toBeOnTheScreen();
    });

    it('draws only the sections the role of the person allows', async () => {
      mockUser = { role: 'moderator' };

      await renderHome([
        { href: '/panel/prova', titleKey: 'admin.noAccess.title' },
        { href: '/panel/altra', titleKey: 'auth.logout', roles: ['admin'] },
      ]);

      expect(screen.getAllByRole('link')).toHaveLength(1);
      expect(screen.getByRole('link', { name: 'Sense accés' })).toBeOnTheScreen();
      expect(screen.queryByRole('link', { name: 'Tanca la sessió' })).not.toBeOnTheScreen();
    });

    it('shows a focus ring on the card the keyboard is on, and only on that one', async () => {
      await renderHome(SECTIONS);
      const ring = (index: number) =>
        StyleSheet.flatten(screen.getAllByTestId('section-ring')[index].props.style);

      await fireEvent(screen.getByRole('link', { name: 'Sense accés' }), 'focus');
      expect(ring(0).boxShadow).toMatch(/^0 0 0 3px #/);
      expect(ring(1).boxShadow).toBeUndefined();

      await fireEvent(screen.getByRole('link', { name: 'Sense accés' }), 'blur');
      expect(ring(0).boxShadow).toBeUndefined();
    });

    it('draws the cards as a solid surface without blur: glass is only for floating layers', async () => {
      await renderHome([...SECTIONS, { href: '/panel/tercera', titleKey: 'admin.skipToContent' }]);

      // Only the welcome is glass, however many sections there are (checklist: 2-3 BlurView).
      expect(screen.queryAllByTestId('blur-view', { includeHiddenElements: true })).toHaveLength(1);
      const card = StyleSheet.flatten(
        screen.getByRole('link', { name: 'Sense accés' }).props.style,
      );
      expect(card.backgroundColor).toBe(colors.dia.surface.glassSolid);
      expect(card.borderColor).toBe(colors.dia.surface.glassBorder);
    });

    it('opens the section of the card that is pressed', async () => {
      await renderHome(SECTIONS);

      await fireEvent.press(screen.getByRole('link', { name: 'Sense accés' }));

      expect(mockPush).toHaveBeenCalledWith('/panel/prova');
    });
  });
});
