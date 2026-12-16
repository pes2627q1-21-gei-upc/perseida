import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { iconProps } from '../../../../__mocks__/phosphorIcons';
import { iconSizes } from '../../../shared/theme';
import { FeedModalShell } from './FeedModalShell';

jest.mock('phosphor-react-native', () =>
  jest.requireActual('../../../../__mocks__/phosphorIcons').mockPhosphor(),
);

// TG-938: the close X of the modals is as big as the rest of the close icons (md).
describe('FeedModalShell, close icon (TG-938)', () => {
  it('draws the X at the md size', async () => {
    await render(
      <FeedModalShell title="Títol" closeLabel="Tanca" onClose={jest.fn()}>
        <Text>contingut</Text>
      </FeedModalShell>,
    );

    expect(screen.getByRole('button', { name: 'Tanca' })).toBeOnTheScreen();
    expect(iconProps('X').size).toBe(iconSizes.md);
  });
});
