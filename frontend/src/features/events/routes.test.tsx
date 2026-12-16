import { fireEvent, render, screen } from '@testing-library/react-native';

import EventDetailsRoute from '../../app/(app)/events/[id]';

const mockParams: { id?: string } = { id: 'event-A' };
const mockIsFocused = { value: true };
const mockSolarLocalRequests: string[] = [];
jest.mock('expo-router', () => {
  const React = jest.requireActual('react');

  return {
    useLocalSearchParams: () => mockParams,
    useIsFocused: () => mockIsFocused.value,
    useFocusEffect: (callback: () => void) => {
      const focused = mockIsFocused.value;
      React.useEffect(() => {
        if (focused) return callback();
      }, [callback, focused]);
    },
  };
});

jest.mock('./components/details/EventDetailsScreen', () => {
  const React = jest.requireActual('react');
  const { Pressable, Text, View } = jest.requireActual('react-native');

  return {
    EventDetailsScreen: ({ eventId }: { eventId: string }) => {
      const [localState, setLocalState] = React.useState('fresh');
      React.useEffect(() => {
        mockSolarLocalRequests.push(eventId);
      }, [eventId]);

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
  mockIsFocused.value = true;
  mockSolarLocalRequests.length = 0;
});

describe('EventDetailsRoute (TG-55)', () => {
  it('does not repeat the solar location request on the initial focus', async () => {
    await render(<EventDetailsRoute />);

    expect(mockSolarLocalRequests).toEqual(['event-A']);
  });

  it('resets event-local state when the route is reopened after back navigation', async () => {
    const route = await render(<EventDetailsRoute />);
    await fireEvent.press(screen.getByRole('button', { name: 'Change local state' }));
    expect(screen.getByText('changed')).toBeOnTheScreen();

    mockIsFocused.value = false;
    await route.rerender(<EventDetailsRoute />);

    expect(screen.getByText('changed')).toBeOnTheScreen();
    expect(mockSolarLocalRequests).toHaveLength(1);

    mockIsFocused.value = true;
    await route.rerender(<EventDetailsRoute />);

    expect(screen.getByText('fresh')).toBeOnTheScreen();
    expect(mockSolarLocalRequests).toHaveLength(2);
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
