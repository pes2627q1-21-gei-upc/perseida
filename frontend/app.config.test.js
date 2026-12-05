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
