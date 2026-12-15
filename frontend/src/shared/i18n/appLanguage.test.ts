import { appLanguage } from './appLanguage';

describe('appLanguage (TG-869)', () => {
  it.each(['ca', 'es', 'en'] as const)('keeps %s, a language of the app', (code) => {
    expect(appLanguage(code)).toBe(code);
  });

  it.each(['fr', 'es-ES', ''])('turns %p, which the app does not have, into Catalan', (code) => {
    expect(appLanguage(code)).toBe('ca');
  });
});
