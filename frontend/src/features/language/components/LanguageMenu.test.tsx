import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import {
  AccessibilityInfo,
  Dimensions,
  Platform,
  type StyleProp,
  StyleSheet,
  type ViewStyle,
} from 'react-native';

import { jsonResponse, mockUserProfile, problemResponse } from '../../../../__mocks__/profile';
import i18n from '../../../shared/i18n';
import { colors, focusRingShadow } from '../../../shared/theme';
import * as tokenStorage from '../../auth/tokenStorage';
import { LanguageMenu } from './LanguageMenu';
import { moveFocusTo } from '../../../shared/a11y/moveFocusTo';

// SecureStore is native: an in-memory map stands in for the device storage.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

jest.mock('../../../shared/a11y/moveFocusTo', () => ({ moveFocusTo: jest.fn() }));

let queryClient: QueryClient;

async function renderMenu() {
  return render(
    <QueryClientProvider client={queryClient}>
      <LanguageMenu />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { mutations: { gcTime: Infinity } } });
  jest
    .spyOn(tokenStorage, 'getTokens')
    .mockResolvedValue({ accessToken: 'access-1', refreshToken: 'refresh-1' });
});

afterEach(async () => {
  queryClient.clear();
  jest.restoreAllMocks();
  await i18n.changeLanguage('ca');
});

function accountAnswers(language: 'ca' | 'es' | 'en') {
  return jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async () =>
      jsonResponse({ ...mockUserProfile, preferred_language: language }),
    );
}

const openMenu = async () =>
  await fireEvent.press(screen.getByRole('button', { name: 'Idioma: CA, Català' }));

describe('LanguageMenu (TG-92)', () => {
  it('TG-92 Criteri 3: closed, it shows the globe and the code of the current language', async () => {
    await renderMenu();

    const button = screen.getByRole('button', { name: 'Idioma: CA, Català' });
    expect(button).toBeCollapsed();
    expect(screen.getByText('CA')).toBeOnTheScreen();
    expect(screen.queryByRole('radio')).not.toBeOnTheScreen();
  });

  it('TG-92 Criteri 3 i 8: open, it lists the three languages by their own name with the current one checked', async () => {
    await renderMenu();

    await openMenu();

    expect(screen.getByRole('button', { name: 'Idioma: CA, Català' })).toBeExpanded();
    expect(screen.getByLabelText('Idioma').props.accessibilityRole).toBe('radiogroup');
    expect(screen.getByRole('radio', { name: 'Català' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Español' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'English' })).not.toBeChecked();
  });

  it('shows Catalan when the active language is one the app does not know', async () => {
    await i18n.changeLanguage('fr');

    await renderMenu();

    expect(screen.getByText('CA')).toBeOnTheScreen();
  });

  it('TG-92 Criteri 9: only the chosen language has the tick, so colour is not the only sign', async () => {
    await renderMenu();
    await openMenu();

    const tick = 'phosphor-react-native-check-bold';
    expect(within(screen.getByRole('radio', { name: 'Català' })).getByTestId(tick)).toBeTruthy();
    expect(
      within(screen.getByRole('radio', { name: 'Español' })).queryByTestId(tick),
    ).not.toBeOnTheScreen();
    expect(
      within(screen.getByRole('radio', { name: 'English' })).queryByTestId(tick),
    ).not.toBeOnTheScreen();
  });

  it('closes when the button is pressed again', async () => {
    await renderMenu();
    await openMenu();

    await openMenu();

    expect(screen.queryByRole('radio')).not.toBeOnTheScreen();
  });

  it('TG-92 Criteri 4 i 5: choosing a language changes the texts, closes the menu and saves it', async () => {
    const fetchSpy = accountAnswers('es');
    await renderMenu();
    await openMenu();

    await fireEvent.press(screen.getByRole('radio', { name: 'Español' }));

    expect(i18n.language).toBe('es');
    expect(screen.queryByRole('radio')).not.toBeOnTheScreen();
    expect(screen.getByText('ES')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Idioma: ES, Español' })).toBeOnTheScreen();
    await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
    const request = fetchSpy.mock.calls[0][0] as Request;
    expect(request.method).toBe('PATCH');
    await expect(request.json()).resolves.toEqual({ preferred_language: 'es' });
  });

  it('TG-92 Criteri 9: announces the change to the screen reader, in the new language', async () => {
    accountAnswers('es');
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    announce.mockClear();
    await renderMenu();
    await openMenu();

    await fireEvent.press(screen.getByRole('radio', { name: 'Español' }));

    expect(announce).toHaveBeenCalledWith('Idioma cambiado a Español');
  });

  it('does not announce anything when the current language is chosen again', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    announce.mockClear();
    await renderMenu();
    await openMenu();

    await fireEvent.press(screen.getByRole('radio', { name: 'Català' }));

    expect(announce).not.toHaveBeenCalled();
  });

  it('TG-92 Criteri 9: the button explains what it does and the status texts are live regions', async () => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => undefined));
    await renderMenu();

    expect(screen.getByRole('button', { name: 'Idioma: CA, Català' }).props.accessibilityHint).toBe(
      "Obre la llista d'idiomes",
    );

    await openMenu();
    await fireEvent.press(screen.getByRole('radio', { name: 'English' }));

    const saving = await screen.findByText(i18n.t('profile.languageMenu.saving'));
    expect(saving.props.accessibilityLiveRegion).toBe('polite');
  });

  it('choosing the current language only closes the menu', async () => {
    const fetchSpy = accountAnswers('ca');
    await renderMenu();
    await openMenu();

    await fireEvent.press(screen.getByRole('radio', { name: 'Català' }));

    expect(screen.queryByRole('radio')).not.toBeOnTheScreen();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('announces that the language is being saved', async () => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => undefined));
    await renderMenu();
    await openMenu();

    await fireEvent.press(screen.getByRole('radio', { name: 'English' }));

    expect(await screen.findByText(i18n.t('profile.languageMenu.saving'))).toBeOnTheScreen();
    expect(screen.queryByRole('alert')).not.toBeOnTheScreen();
  });

  it('TG-92 Criteri 6: if saving fails the change stays, an error shows and it can be retried', async () => {
    let fail = true;
    const fetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () =>
        fail ? problemResponse(503, 'DATABASE_UNAVAILABLE') : jsonResponse(mockUserProfile),
      );
    await renderMenu();
    await openMenu();
    await fireEvent.press(screen.getByRole('radio', { name: 'Español' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(i18n.t('profile.languageMenu.error'));
    expect(i18n.language).toBe('es');
    expect(screen.getByText('ES')).toBeOnTheScreen();

    fail = false;
    await fireEvent.press(screen.getByRole('button', { name: i18n.t('profile.retry') }));

    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeOnTheScreen());
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('TG-92 Criteri 9 (WCAG 4.1.3): on iOS the error is announced once, since iOS ignores live regions', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => problemResponse(503, 'DATABASE_UNAVAILABLE'));
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    announce.mockClear();
    await renderMenu();
    await openMenu();
    await fireEvent.press(screen.getByRole('radio', { name: 'Español' }));
    await screen.findByRole('alert');

    expect(announce).toHaveBeenCalledWith(i18n.t('profile.languageMenu.error'));
    expect(announce).toHaveBeenCalledTimes(2); // the change and the error
  });

  it('on Android the error is not announced by hand, the live region does it', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => problemResponse(503, 'DATABASE_UNAVAILABLE'));
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    announce.mockClear();
    await renderMenu();
    await openMenu();
    await fireEvent.press(screen.getByRole('radio', { name: 'Español' }));
    await screen.findByRole('alert');

    expect(announce).toHaveBeenCalledTimes(1); // only the change
  });
});

// TG-95 criteri 9: on the web (the admin panel) the open list closes with Escape, as the dialogs
// and the side panel of the map do (WCAG 2.1.1 and 2.1.2). Jest's React Native environment has
// no DOM: a minimal document records the key listeners, as in EventSheet.test.tsx.
describe('LanguageMenu with the keyboard on the web (TG-95 criteri 9)', () => {
  type KeyListener = (event: { key: string }) => void;
  const realDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  let listeners: KeyListener[];

  beforeEach(() => {
    jest.replaceProperty(Platform, 'OS', 'web');
    listeners = [];
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: {
        addEventListener: jest.fn((type: string, listener: KeyListener) => {
          if (type === 'keydown') listeners.push(listener);
        }),
        removeEventListener: jest.fn((type: string, listener: KeyListener) => {
          if (type === 'keydown') listeners = listeners.filter((other) => other !== listener);
        }),
      },
    });
  });

  afterEach(() => {
    if (realDocument) Object.defineProperty(globalThis, 'document', realDocument);
    else Reflect.deleteProperty(globalThis, 'document');
  });

  const press = async (key: string) =>
    await act(async () => {
      for (const listener of [...listeners]) listener({ key });
    });

  it('TG-95 Criteri 9: Escape closes the open list', async () => {
    await renderMenu();
    await openMenu();
    expect(screen.getAllByRole('radio')).toHaveLength(3);

    await press('Escape');

    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Idioma: CA, Català' })).toBeCollapsed();
  });

  it('TG-95 Criteri 9: Escape does not change the language', async () => {
    const fetchSpy = accountAnswers('ca');
    await renderMenu();
    await openMenu();

    await press('Escape');

    expect(i18n.language).toBe('ca');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('TG-95 Criteri 9: other keys leave the list open', async () => {
    await renderMenu();
    await openMenu();

    await press('Tab');

    expect(screen.getAllByRole('radio')).toHaveLength(3);
  });

  it('stops listening to the keyboard once it is gone', async () => {
    const { unmount } = await renderMenu();
    await openMenu();

    await unmount();

    expect(listeners).toHaveLength(0);
  });
});

const flat = (style: unknown) => StyleSheet.flatten(style as StyleProp<ViewStyle>) ?? {};

// TG-95 review: in the admin top bar the menu takes its own room in the row (placement inline);
// only the open list floats, under the button. In the profile card it keeps floating at the top
// right, as before.
describe('LanguageMenu placement (TG-95 criteri 3)', () => {
  // The prop is new: spread so that this file compiles before it exists (TDD, ADR-0028).
  const inline = { placement: 'inline' } as object;

  async function renderInline() {
    return render(
      <QueryClientProvider client={queryClient}>
        <LanguageMenu {...inline} />
      </QueryClientProvider>,
    );
  }

  const root = () => screen.getByRole('button', { name: 'Idioma: CA, Català' }).parent!;

  it('TG-95 Criteri 3: inline, the menu sits in the flow of the bar, not on top of it', async () => {
    await renderInline();

    expect(flat(root().props.style).position).not.toBe('absolute');
  });

  it('TG-95 Criteri 3: inline, the open list floats over what is under it', async () => {
    await renderInline();
    await openMenu();

    expect(flat(screen.getByLabelText('Idioma').props.style).position).toBe('absolute');
  });

  // At 360 px the sign-out button wraps under the menu. On the web every View is a stacking
  // context, so a later sibling is drawn over the open list and takes its taps.
  it('TG-95 Criteri 9: inline, the menu is drawn over the siblings that come after it', async () => {
    await renderInline();

    expect(flat(root().props.style).zIndex).toBeGreaterThan(0);
  });

  it('floats at the top right of the profile card by default', async () => {
    await renderMenu();

    expect(flat(root().props.style).position).toBe('absolute');
  });
});

// TG-95 criteri 8: announceForAccessibility does nothing on the web, so the change is also told
// by a live region, which every screen reader reads.
describe('LanguageMenu tells the change in a live region (TG-95 criteri 8)', () => {
  const isPolite = (props: Record<string, unknown>) =>
    props.accessibilityLiveRegion === 'polite' || props['aria-live'] === 'polite';
  let afterTest: (() => void) | undefined;

  afterEach(() => {
    afterTest?.();
    afterTest = undefined;
  });

  it('TG-95 Criteri 8: on the web, after choosing English, a polite live region says it, in English, only to the screen reader', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    // No DOM in Jest: the open menu listens to Escape on this minimal document.
    const realDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: { addEventListener: jest.fn(), removeEventListener: jest.fn() },
    });
    afterTest = () => {
      if (realDocument) Object.defineProperty(globalThis, 'document', realDocument);
      else Reflect.deleteProperty(globalThis, 'document');
    };
    accountAnswers('en');
    await renderMenu();
    await openMenu();

    await fireEvent.press(screen.getByRole('radio', { name: 'English' }));

    const message = screen.getByText('Language changed to English');
    let region: typeof message | null = message;
    while (region && !isPolite(region.props as Record<string, unknown>)) region = region.parent;
    expect(region).not.toBeNull();
    // Visually hidden (sr-only): it must not cover the content until the next tap.
    expect(flat(region!.props.style)).toEqual(
      expect.objectContaining({ position: 'absolute', width: 1, height: 1, overflow: 'hidden' }),
    );
  });

  it.each(['ios', 'android'] as const)(
    'TG-95 Criteri 8: on %s the change is only announced, with no text on the screen',
    async (os) => {
      jest.replaceProperty(Platform, 'OS', os);
      accountAnswers('en');
      const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
      announce.mockClear();
      await renderMenu();
      await openMenu();

      await fireEvent.press(screen.getByRole('radio', { name: 'English' }));

      expect(screen.queryByText('Language changed to English')).not.toBeOnTheScreen();
      expect(announce).toHaveBeenCalledTimes(1);
      expect(announce).toHaveBeenCalledWith('Language changed to English');
    },
  );
});

// TG-95 criteri 9 (WCAG 2.4.7): the keyboard sees where it is, with the ring of the theme, as
// on QuietButton and the cards of the panel.
describe('LanguageMenu focus ring (TG-95 criteri 9)', () => {
  const ring = expect.stringContaining(focusRingShadow(colors.dia.focusRing));
  const shadow = (element: { props: { style?: unknown } }) => flat(element.props.style).boxShadow;

  it('TG-95 Criteri 9: the button shows the ring when it has the focus and drops it on leaving', async () => {
    await renderMenu();
    const button = () => screen.getByRole('button', { name: 'Idioma: CA, Català' });
    expect(shadow(button())).not.toEqual(ring);

    await fireEvent(button(), 'focus');
    expect(shadow(button())).toEqual(ring);

    await fireEvent(button(), 'blur');
    expect(shadow(button())).not.toEqual(ring);
  });

  it('TG-95 Criteri 9: each language of the list shows the ring when it has the focus', async () => {
    await renderMenu();
    await openMenu();
    const option = () => screen.getByRole('radio', { name: 'English' });
    expect(shadow(option())).not.toEqual(ring);

    await fireEvent(option(), 'focus');
    expect(shadow(option())).toEqual(ring);
    // Only the one with the focus.
    expect(shadow(screen.getByRole('radio', { name: 'Español' }))).not.toEqual(ring);

    await fireEvent(option(), 'blur');
    expect(shadow(option())).not.toEqual(ring);
  });
});

describe('LanguageMenu closes on a touch anywhere (TG-863)', () => {
  const button = () => screen.getByRole('button', { name: 'Idioma: CA, Català' });
  const modal = () => screen.getByTestId('language-menu-modal');

  it('TG-863: a touch outside the list closes it and keeps the language', async () => {
    const fetchSpy = accountAnswers('ca');
    await renderMenu();
    await openMenu();

    await fireEvent.press(screen.getByTestId('language-menu-backdrop'));

    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    expect(button()).toBeCollapsed();
    expect(i18n.language).toBe('ca');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('TG-863: the list is over the whole screen, and the back button of Android closes it', async () => {
    await renderMenu();
    await openMenu();
    expect(modal().props.transparent).toBe(true);
    expect(within(modal()).getAllByRole('radio')).toHaveLength(3);

    await fireEvent(modal(), 'requestClose');

    expect(screen.queryAllByRole('radio')).toHaveLength(0);
  });

  it('TG-863: the escape gesture of VoiceOver closes the list', async () => {
    await renderMenu();
    await openMenu();

    await fireEvent(screen.getByLabelText('Idioma'), 'accessibilityEscape');

    expect(screen.queryAllByRole('radio')).toHaveLength(0);
  });
});

describe('LanguageMenu modal and keyboard (TG-863 review)', () => {
  beforeEach(() => jest.mocked(moveFocusTo).mockClear());
  const backdrop = () => screen.getByTestId('language-menu-backdrop');

  // react-native-web gives every Pressable tabIndex 0, and the focus trap of the modal focuses
  // the first element that takes it: the backdrop is out of the keyboard and after the list.
  it('TG-863: the backdrop takes no keyboard focus and comes after the list', async () => {
    await renderMenu();
    await openMenu();

    expect(backdrop().props.focusable).toBe(false);
    expect(backdrop().props.tabIndex).toBe(-1);
    const drawn = JSON.stringify(screen.toJSON());
    expect(drawn.indexOf('English')).toBeLessThan(drawn.indexOf('language-menu-backdrop'));
    expect(flat(screen.getByLabelText('Idioma').props.style).zIndex).toBeGreaterThan(0);
  });

  it('TG-863: on the web the dialog of the modal has a name', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    const realDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: { addEventListener: jest.fn(), removeEventListener: jest.fn() },
    });

    await renderMenu();
    await openMenu();
    expect(screen.getByTestId('language-menu-modal').props['aria-label']).toBe('Idioma');

    await fireEvent.press(backdrop());
    // The focus trap of the modal already gives the focus back on the web.
    expect(moveFocusTo).not.toHaveBeenCalled();

    if (realDocument) Object.defineProperty(globalThis, 'document', realDocument);
    else Reflect.deleteProperty(globalThis, 'document');
  });

  it('TG-863: closing gives the screen reader focus back to the button', async () => {
    await renderMenu();
    expect(moveFocusTo).not.toHaveBeenCalled();
    await openMenu();

    await fireEvent.press(backdrop());

    expect(moveFocusTo).toHaveBeenCalledTimes(1);
  });

  it('TG-863: the list closes if the width of the window changes, as it would be misplaced', async () => {
    const window = Dimensions.get('window');
    await renderMenu();
    await openMenu();

    await act(async () => Dimensions.set({ window: { ...window, width: window.width + 100 } }));

    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    await act(async () => Dimensions.set({ window }));
  });
});
