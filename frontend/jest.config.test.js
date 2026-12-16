/* eslint-env jest */
/* eslint-disable @typescript-eslint/no-require-imports */
const config = require('./jest.config');

const ignored = (path) =>
  config.testPathIgnorePatterns.some((pattern) => new RegExp(pattern).test(path));

it('leaves the Playwright specs to Playwright', () => {
  expect(ignored('/repo/frontend/e2e/admin/access.spec.ts')).toBe(true);
  expect(ignored('C:\\repo\\frontend\\e2e\\admin\\access.spec.ts')).toBe(true);
});

it('still runs the unit tests of the app', () => {
  expect(ignored('/repo/frontend/src/features/events/EventsScreen.test.tsx')).toBe(false);
  expect(ignored('C:\\repo\\frontend\\src\\features\\events\\EventsScreen.test.tsx')).toBe(false);
});
