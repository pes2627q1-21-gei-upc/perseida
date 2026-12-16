import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { EventOrb } from './EventOrb';
import { MARKER_SIZE } from './markerIcon';

// Every icon is a view that says its name, so the test sees which one the orb wears.
jest.mock('phosphor-react-native', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return new Proxy(
    {},
    {
      get: (_target, name: string) =>
        function Icon({ size }: { size?: number }) {
          return <View testID={`icon-${name}`} style={{ width: size }} />;
        },
    },
  );
});

// The orb is decorative, hidden from the screen reader: the test looks into it all the same.
const HIDDEN = { includeHiddenElements: true };

describe('EventOrb', () => {
  it('wears the binoculars of the map markers for an outing (TG-668)', async () => {
    await render(<EventOrb category="outing" active={false} />);

    expect(screen.getByTestId('icon-Binoculars', HIDDEN)).toBeOnTheScreen();
    expect(screen.queryByTestId('icon-Tent', HIDDEN)).toBeNull();
  });

  it('wears the icon of its category for an event', async () => {
    await render(<EventOrb category="lunar" active={false} />);

    expect(screen.getByTestId('icon-Moon', HIDDEN)).toBeOnTheScreen();
  });

  it('is the size of the marker of the map by default', async () => {
    await render(<EventOrb category="lunar" active={false} />);

    const orb = StyleSheet.flatten(screen.getByTestId('event-orb', HIDDEN).props.style);
    expect(orb.width).toBe(MARKER_SIZE);
    expect(StyleSheet.flatten(screen.getByTestId('icon-Moon', HIDDEN).props.style).width).toBe(24);
  });

  it('grows with its size: the icon and the ring go with it (TG-55)', async () => {
    await render(<EventOrb category="solar" active size={MARKER_SIZE * 2} />);

    const orb = StyleSheet.flatten(screen.getByTestId('event-orb', HIDDEN).props.style);
    expect(orb.width).toBe(MARKER_SIZE * 2);
    expect(orb.height).toBe(MARKER_SIZE * 2);
    expect(StyleSheet.flatten(screen.getByTestId('icon-Sun', HIDDEN).props.style).width).toBe(48);
    expect(StyleSheet.flatten(screen.getByTestId('event-orb-ring', HIDDEN).props.style).width).toBe(
      MARKER_SIZE * 2,
    );
  });
});
