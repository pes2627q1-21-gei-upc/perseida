import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { SkyBackground } from './SkyBackground';

describe('SkyBackground', () => {
  // TG-361 (9290d4f2): the scene clips whatever its layers draw past its edges.
  it('TG-361 clips what is drawn past its edges', async () => {
    await render(
      <SkyBackground>
        <Text>content</Text>
      </SkyBackground>,
    );

    expect(screen.toJSON()).toHaveStyle({ flex: 1, overflow: 'hidden' });
  });
});
