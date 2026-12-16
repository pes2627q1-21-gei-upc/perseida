import { screen } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import { Text } from 'react-native';

import RootLayout from '../../../app/_layout';
import { useReminderPresentation } from '../../notifications/reminderPresentation';

// TG-75 (task TG-776): the Android channel and the foreground handler are set up as soon as the
// app starts, not once the session is ready: a push that arrives with the app closed, or before
// the login, must already find the channel (vibration, light, name) and not a default one.
jest.mock('../../notifications/reminderPresentation', () => ({
  useReminderPresentation: jest.fn(),
}));

// Tailwind's stylesheet is not JavaScript; the fonts load at once.
jest.mock('../../../../global.css', () => ({}));
jest.mock('expo-font', () => ({
  ...jest.requireActual('expo-font'),
  useFonts: () => [true, null],
}));

const mockedPresentation = useReminderPresentation as jest.MockedFunction<
  typeof useReminderPresentation
>;

afterEach(() => mockedPresentation.mockClear());

describe('root layout and the reminder presentation (TG-75)', () => {
  it('applies the presentation on mount, with no session involved', async () => {
    await renderRouter(
      {
        _layout: RootLayout,
        index: function Home() {
          return <Text>home-route</Text>;
        },
      },
      { initialUrl: '/' },
    );
    await screen.findByText('home-route');

    expect(mockedPresentation).toHaveBeenCalled();
  });
});
