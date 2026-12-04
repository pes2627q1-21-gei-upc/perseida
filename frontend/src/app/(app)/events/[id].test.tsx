import { act, fireEvent, render, screen } from '@testing-library/react-native';

import EventDetailsRoute from './[id]';

const mockParams: { id?: string } = { id: 'event-A' };
const mockFocusCallbacks: Array<() => void> = [];
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (callback: () => void) => {
    mockFocusCallbacks.push(callback);
  },
}));

jest.mock('../../../features/events/components/details/EventDetailsScreen', () => {
  const React = jest.requireActual('react');
  const { Pressable, Text, View } = jest.requireActual('react-native');

  return {
    EventDetailsScreen: ({ eventId }: { eventId: string }) => {
      const [localState, setLocalState] = React.useState('fresh');
      return (
        <View>
          <Text testID="event-id">{eventId}</Text>
          <Text>{localState}</Text>
          <Pressable accessibilityRole="button" onPress={() => setLocalState('changed')}>
            <Text>Change local state</Text>
          </Pressable>
        </View>
      );
    },
  };
});

beforeEach(() => {
  mockParams.id = 'event-A';
  mockFocusCallbacks.length = 0;
});

describe('EventDetailsRoute (TG-55)', () => {
  it('resets event-local state when the route is reopened after back navigation', async () => {
    await render(<EventDetailsRoute />);
    await fireEvent.press(screen.getByRole('button', { name: 'Change local state' }));
    expect(screen.getByText('changed')).toBeOnTheScreen();

    const onFocus = mockFocusCallbacks.at(-1);
    expect(onFocus).toBeDefined();
    await act(async () => onFocus?.());

    expect(screen.getByText('fresh')).toBeOnTheScreen();
  });

  it('resets event-local state when the route changes from event A to event B', async () => {
    const route = await render(<EventDetailsRoute />);
    await fireEvent.press(screen.getByRole('button', { name: 'Change local state' }));

    mockParams.id = 'event-B';
    await route.rerender(<EventDetailsRoute />);

    expect(screen.getByText('event-B')).toBeOnTheScreen();
    expect(screen.getByText('fresh')).toBeOnTheScreen();
  });

  it('passes an empty id when the route parameter is missing', async () => {
    mockParams.id = undefined;
    await render(<EventDetailsRoute />);

    expect(screen.getByTestId('event-id').props.children).toBe('');
  });
});
