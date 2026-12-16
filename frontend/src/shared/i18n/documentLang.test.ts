import { getLocales } from 'expo-localization';

jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));

const mockedGetLocales = jest.mocked(getLocales);

function setDeviceLanguages(...codes: string[]) {
  mockedGetLocales.mockReturnValue(codes.map((languageCode) => ({ languageCode })) as never);
}

// Jest's React Native environment has no DOM: a minimal document stands in for the page of the
// web panel, with the root element whose `lang` screen readers use (WCAG 3.1.1).
const realDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
let fakeDocument: { documentElement: { lang: string } };

beforeEach(() => {
  fakeDocument = { documentElement: { lang: '' } };
  Object.defineProperty(globalThis, 'document', { configurable: true, value: fakeDocument });
});

afterEach(() => {
  if (realDocument) Object.defineProperty(globalThis, 'document', realDocument);
  else Reflect.deleteProperty(globalThis, 'document');
});

/**
 * The module initialises i18next on import, so each case loads a fresh copy, on the web. The
 * copy of React Native is fresh too: its Platform is set to the web inside the same registry.
 */
function loadI18nOnTheWeb() {
  let i18n!: typeof import('./index').default;
  jest.isolateModules(() => {
    // A fresh copy needs a synchronous require: Jest here cannot run a dynamic import().
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Platform } = require('react-native') as typeof import('react-native');
    jest.replaceProperty(Platform, 'OS', 'web');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    i18n = require('./index').default;
  });
  return i18n;
}

describe('language of the web page (TG-95 criteri 8, WCAG 3.1.1 i 3.1.2)', () => {
  it.each(['ca', 'es', 'en'])('TG-95 Criteri 8: the page starts in %s', (code) => {
    setDeviceLanguages(code);

    loadI18nOnTheWeb();

    expect(fakeDocument.documentElement.lang).toBe(code);
  });

  it('TG-95 Criteri 8: the page starts in Catalan when the device language is not supported', () => {
    setDeviceLanguages('fr');

    loadI18nOnTheWeb();

    expect(fakeDocument.documentElement.lang).toBe('ca');
  });

  it('TG-95 Criteri 8: the language of the page follows each change of language', async () => {
    setDeviceLanguages('ca');
    const i18n = loadI18nOnTheWeb();

    await i18n.changeLanguage('en');
    expect(fakeDocument.documentElement.lang).toBe('en');

    await i18n.changeLanguage('es');
    expect(fakeDocument.documentElement.lang).toBe('es');
  });
});
