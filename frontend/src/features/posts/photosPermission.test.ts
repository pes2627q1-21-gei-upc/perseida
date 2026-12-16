import appJson from '../../../app.json';

// TG-96 (criterion 6, review of PR #253): the text of the native photo permission of iOS
// (NSPhotoLibraryUsageDescription) in the three languages of the app. Expo prebuild writes each
// `expo.locales` file to <lang>.lproj/InfoPlist.strings; the keys under `ios` only go to iOS.
type Expo = {
  plugins: unknown[];
  locales?: Record<string, string>;
  ios?: { infoPlist?: Record<string, unknown> };
};
const expo = (appJson as { expo: Expo }).expo;
const LANGUAGES = ['ca', 'es', 'en'] as const;

function photosPermission(): string | undefined {
  const entry = expo.plugins.find(
    (plugin) => Array.isArray(plugin) && plugin[0] === 'expo-image-picker',
  ) as [string, { photosPermission?: string }] | undefined;
  return entry?.[1].photosPermission;
}

function localizedText(language: string): unknown {
  const path = expo.locales?.[language];
  if (!path) return undefined;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const file = require(`../../../${path.replace(/^\.\//, '')}`) as {
    ios?: { NSPhotoLibraryUsageDescription?: unknown };
  };
  return file.ios?.NSPhotoLibraryUsageDescription;
}

describe('TG-96 photo permission text of iOS', () => {
  it.each(LANGUAGES)('has a text in %s', (language) => {
    const text = localizedText(language);

    expect(typeof text).toBe('string');
    expect((text as string).trim().length).toBeGreaterThan(0);
  });

  it('has a different text in each language', () => {
    expect(new Set(LANGUAGES.map(localizedText)).size).toBe(LANGUAGES.length);
  });

  it('keeps the Catalan text as the default of the plugin', () => {
    expect(localizedText('ca')).toBe(photosPermission());
  });

  it('lets iOS use the localized texts of the app', () => {
    expect(expo.ios?.infoPlist?.CFBundleAllowMixedLocalizations).toBe(true);
  });
});
