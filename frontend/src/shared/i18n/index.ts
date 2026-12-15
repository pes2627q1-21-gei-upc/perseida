import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { Platform } from 'react-native';

import ca from '../../../locales/ca.json';
import en from '../../../locales/en.json';
import es from '../../../locales/es.json';
import { DEFAULT_LANGUAGE, detectLanguage, SUPPORTED_LANGUAGES } from './detectLanguage';

export {
  DEFAULT_LANGUAGE,
  detectLanguage,
  isLanguage,
  SUPPORTED_LANGUAGES,
} from './detectLanguage';
export type { Language } from './detectLanguage';
export { appLanguage } from './appLanguage';

// The texts are bundled, so init is synchronous and t() never runs before they are loaded.
void i18n.use(initReactI18next).init({
  resources: { ca: { translation: ca }, es: { translation: es }, en: { translation: en } },
  lng: detectLanguage(),
  fallbackLng: DEFAULT_LANGUAGE,
  supportedLngs: [...SUPPORTED_LANGUAGES],
  initAsync: false,
  interpolation: { escapeValue: false },
});

// On the web the page says its language, so screen readers read it with the right voice (WCAG
// 3.1.1); it follows every change of language. Native apps have no document.
if (Platform.OS === 'web' && typeof document !== 'undefined') {
  const setPageLanguage = (language: string) => {
    document.documentElement.lang = language;
  };
  setPageLanguage(i18n.language);
  i18n.on('languageChanged', setPageLanguage);
}

export default i18n;
