/* eslint-env jest */
// Public configuration used by the API client in tests.
process.env.EXPO_PUBLIC_API_BASE_URL = 'http://api.test';

// Tests run in Catalan, whatever language the machine running them uses.
// eslint-disable-next-line @typescript-eslint/no-require-imports
require('./src/shared/i18n').default.changeLanguage('ca');

// The timers of TanStack Query (the garbage collection of a query or a mutation lasts 5 minutes,
// and survives `client.clear()` when the screen unmounts after it) must not keep the process
// alive: an unref'd timer still fires, but Jest can exit without waiting for it.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { timeoutManager } = require('@tanstack/react-query');

const unref = (timer) => {
  if (typeof timer === 'object' && typeof timer.unref === 'function') timer.unref();
  return timer;
};
timeoutManager.setTimeoutProvider({
  setTimeout: (callback, delay) => unref(setTimeout(callback, delay)),
  clearTimeout: (timer) => clearTimeout(timer),
  setInterval: (callback, delay) => unref(setInterval(callback, delay)),
  clearInterval: (timer) => clearInterval(timer),
});

// The testing library of expo-router mocks Reanimated with `react-native-reanimated/mock`, which
// lacks useReducedMotion (the notifications notice and the sheets use it): that mock is the one
// of the project in every test.
jest.mock('react-native-reanimated/mock', () =>
  jest.requireActual('./__mocks__/react-native-reanimated'),
);

// expo-sqlite and expo-network are native: their simulations in __mocks__ (TG-66). Mocked
// explicitly so the code and `jest.requireMock` share the same instance (and its state).
jest.mock('expo-sqlite');
jest.mock('expo-network');

// expo-crypto is native: its randomUUID is the one of Node, so the client ids of the outbox
// (TG-66) are real UUIDs v4. The rest of the module is the real one.
jest.mock('expo-crypto', () => ({
  ...jest.requireActual('expo-crypto'),
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  randomUUID: () => require('crypto').randomUUID(),
}));
