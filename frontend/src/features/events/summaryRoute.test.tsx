import { fireEvent, render, screen } from '@testing-library/react-native';

import EventSummaryRoute from '../../app/(app)/events/summary/[id]';

// TG-964 (US TG-950): `/events/summary/{id}`, the page of the summary of an event. Like
// `/events/{id}` (routes.test.tsx): Expo Router keeps it mounted in the stack, so its local state
// is reset after a real blur and refocus, and when the id changes.
const mockParams: { id?: string } = { id: 'event-A' };
const mockIsFocused = { value: true };
const mockMountedWith: string[] = [];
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

jest.mock('../../features/events/components/EventSummaryScreen', () => {
  const React = jest.requireActual('react');
  const { Pressable, Text, View } = jest.requireActual('react-native');

  return {
    EventSummaryScreen: ({ eventId }: { eventId: string }) => {
      const [localState, setLocalState] = React.useState('fresh');
      React.useEffect(() => {
        mockMountedWith.push(eventId);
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
  mockMountedWith.length = 0;
});

describe('EventSummaryRoute (TG-964)', () => {
  it('shows the summary page of the event of the route', async () => {
    await render(<EventSummaryRoute />);

    expect(screen.getByTestId('event-id').props.children).toBe('event-A');
    expect(mockMountedWith).toEqual(['event-A']);
  });

  it('resets its local state when the route is reopened after going back to it', async () => {
    const route = await render(<EventSummaryRoute />);
    await fireEvent.press(screen.getByRole('button', { name: 'Change local state' }));
    expect(screen.getByText('changed')).toBeOnTheScreen();

    mockIsFocused.value = false;
    await route.rerender(<EventSummaryRoute />);

    expect(screen.getByText('changed')).toBeOnTheScreen();
    expect(mockMountedWith).toHaveLength(1);

    mockIsFocused.value = true;
    await route.rerender(<EventSummaryRoute />);

    expect(screen.getByText('fresh')).toBeOnTheScreen();
    expect(mockMountedWith).toHaveLength(2);
  });

  it('resets its local state when the route changes from event A to event B', async () => {
    const route = await render(<EventSummaryRoute />);
    await fireEvent.press(screen.getByRole('button', { name: 'Change local state' }));

    mockParams.id = 'event-B';
    await route.rerender(<EventSummaryRoute />);

    expect(screen.getByText('event-B')).toBeOnTheScreen();
    expect(screen.getByText('fresh')).toBeOnTheScreen();
  });

  it('passes an empty id when the route parameter is missing', async () => {
    mockParams.id = undefined;
    await render(<EventSummaryRoute />);

    expect(screen.getByTestId('event-id').props.children).toBe('');
  });
});
