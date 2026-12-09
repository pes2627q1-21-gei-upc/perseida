/* eslint-env jest */
/* eslint-disable @typescript-eslint/no-require-imports */
const configure = require('./app.config');

const config = {
  android: { package: 'app.perseida', googleServicesFile: './google-services.json' },
};

afterEach(() => delete process.env.EXPO_PUBLIC_E2E_BUILD);

it('preserves Firebase configuration in ordinary builds', () => {
  expect(configure({ config })).toEqual(config);
});

it('omits Firebase configuration only for an explicitly enabled E2E build', () => {
  process.env.EXPO_PUBLIC_E2E_BUILD = 'true';
  const result = configure({ config });
  expect(result.android).toEqual({ package: 'app.perseida' });
  expect(config.android.googleServicesFile).toBe('./google-services.json');
});

it('allows cleartext traffic to the local API only in an E2E build', () => {
  expect(configure({ config }).mods).toBeUndefined();
  process.env.EXPO_PUBLIC_E2E_BUILD = 'true';
  expect(typeof configure({ config }).mods.android.manifest).toBe('function');
});

it('sets the cleartext attribute on the application element', () => {
  const manifest = { manifest: { application: [{ $: { 'android:name': '.MainApplication' } }] } };
  expect(configure.allowCleartext(manifest).manifest.application[0].$).toEqual({
    'android:name': '.MainApplication',
    'android:usesCleartextTraffic': 'true',
  });
});
