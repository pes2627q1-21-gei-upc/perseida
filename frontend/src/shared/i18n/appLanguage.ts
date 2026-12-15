import { DEFAULT_LANGUAGE, type Language, SUPPORTED_LANGUAGES } from './detectLanguage';

/** The language of the app for an i18next code: one of ca, es or en, or Catalan otherwise. */
export function appLanguage(code: string): Language {
  return SUPPORTED_LANGUAGES.find((language) => language === code) ?? DEFAULT_LANGUAGE;
}
