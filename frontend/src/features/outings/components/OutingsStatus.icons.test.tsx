import { render } from '@testing-library/react-native';

import { iconProps, weightOf } from '../../../../__mocks__/phosphorIcons';
import { iconSizes } from '../../../shared/theme';
import { OutingsStatus } from './OutingsStatus';

jest.mock('phosphor-react-native', () =>
  jest.requireActual('../../../../__mocks__/phosphorIcons').mockPhosphor(),
);

// TG-938: the + of every «new» action has the same bold weight.
describe('OutingsStatus, icon of the empty state (TG-938)', () => {
  it('draws the + of the create button in bold, at the lg size', async () => {
    await render(<OutingsStatus state="empty" message="Cap sortida" onCreate={jest.fn()} />);

    expect(weightOf('Plus')).toBe('bold');
    expect(iconProps('Plus').size).toBe(iconSizes.lg);
  });
});
