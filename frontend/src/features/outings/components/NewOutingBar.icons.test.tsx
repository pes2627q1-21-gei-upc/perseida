import { render } from '@testing-library/react-native';

import { iconProps, weightOf } from '../../../../__mocks__/phosphorIcons';
import { iconSizes } from '../../../shared/theme';
import { NewOutingBar } from './NewOutingBar';

jest.mock('phosphor-react-native', () =>
  jest.requireActual('../../../../__mocks__/phosphorIcons').mockPhosphor(),
);

// TG-938: the + of every «new» action has the same bold weight.
describe('NewOutingBar, icon (TG-938)', () => {
  it('draws the + in bold, at the md size', async () => {
    await render(<NewOutingBar onPress={jest.fn()} />);

    expect(weightOf('Plus')).toBe('bold');
    expect(iconProps('Plus').size).toBe(iconSizes.md);
  });
});
