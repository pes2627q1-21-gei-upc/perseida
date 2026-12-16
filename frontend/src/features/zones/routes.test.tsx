import { render, screen } from '@testing-library/react-native';

import ZonesRoute from '../../app/(app)/zones/[eventId]';

let mockParams: Record<string, string | undefined> = {};
jest.mock('expo-router', () => ({ useLocalSearchParams: () => mockParams }));

// The screen has its own tests: here only that the route gives it the event of the URL.
jest.mock('./components/ZonesScreen', () => {
  const { Text } = jest.requireActual('react-native');
  return {
    ZonesScreen: ({ eventId }: { eventId: string }) => (
      <Text testID="screen">{`zones:${eventId}`}</Text>
    ),
  };
});

describe('route of the zones (TG-72)', () => {
  it('/zones/{eventId} shows the zones screen of that event', async () => {
    mockParams = { eventId: 'event-1' };
    await render(<ZonesRoute />);

    expect(screen.getByTestId('screen')).toHaveTextContent('zones:event-1');
  });
});
