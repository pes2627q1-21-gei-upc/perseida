// TG-62: the texts of the new error codes of the follows, approved in the catalogue.
import ca from '../../../locales/ca.json';
import en from '../../../locales/en.json';
import es from '../../../locales/es.json';

const APPROVED: Record<string, { ca: string; es: string; en: string }> = {
  CANNOT_FOLLOW_SELF: {
    ca: 'No et pots seguir a tu mateix.',
    es: 'No puedes seguirte a ti mismo.',
    en: "You can't follow yourself.",
  },
  USER_NOT_FOLLOWABLE: {
    ca: 'No pots seguir aquest compte ara mateix.',
    es: 'No puedes seguir esta cuenta ahora mismo.',
    en: "You can't follow this account right now.",
  },
  FOLLOW_BLOCKED: {
    ca: 'No pots seguir aquest usuari.',
    es: 'No puedes seguir a este usuario.',
    en: "You can't follow this user.",
  },
  INVALID_FOLLOW_CURSOR: {
    // Aligned with the other cursor codes (INVALID_USER_CURSOR): it says to reload the list.
    ca: 'La pàgina demanada no és vàlida. Torna a carregar la llista.',
    es: 'La página solicitada no es válida. Vuelve a cargar la lista.',
    en: "The requested page isn't valid. Please reload the list.",
  },
};

const errors = (file: unknown) => (file as { errors: Record<string, string> }).errors;

describe('follow error texts (TG-62, approved catalogue)', () => {
  it.each(Object.keys(APPROVED))('%s has the approved text in ca, es and en', (code) => {
    expect(errors(ca)[code]).toBe(APPROVED[code]?.ca);
    expect(errors(es)[code]).toBe(APPROVED[code]?.es);
    expect(errors(en)[code]).toBe(APPROVED[code]?.en);
  });
});
