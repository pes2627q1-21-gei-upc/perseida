module.exports = {
  preset: 'jest-expo',
  // The first render of each file transforms React Native 0.88 from a cold cache (always the case in CI).
  testTimeout: 30000,
  setupFiles: ['<rootDir>/jest.setup.js'],
  modulePathIgnorePatterns: ['<rootDir>/.stryker-tmp'],
  // The tests of the Node scripts are ES modules and run with `node --test` (see the CI).
  // The Playwright specs of the admin panel run with `pnpm e2e:admin`.
  testPathIgnorePatterns: ['/node_modules/', '<rootDir>/scripts/', '[/\\\\]e2e[/\\\\]'],
  moduleNameMapper: { '^@/(.*)$': '<rootDir>/src/$1' },
  collectCoverageFrom: ['src/**/*.{ts,tsx}', '!src/**/*.d.ts', '!src/**/index.ts'],
  coverageReporters: ['lcov', 'text'],
  coverageThreshold: {
    global: {
      branches: 80,
      functions: 80,
      lines: 80,
      statements: 80,
    },
  },
};
