import { render, screen } from '@testing-library/react-native';

import { EventOrb } from './EventOrb';

// Every icon is a view that says its name, so the test sees which one the orb wears.
jest.mock('phosphor-react-native', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return new Proxy(
    {},
    {
      get: (_target, name: string) =>
        function Icon() {
          return <View testID={`icon-${name}`} />;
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
});
