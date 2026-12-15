import { render } from '@testing-library/react-native';

import { weightOf } from '../../../../__mocks__/phosphorIcons';
import { ReloadFailedAlert } from './ReloadFailedAlert';

jest.mock('phosphor-react-native', () =>
  jest.requireActual('../../../../__mocks__/phosphorIcons').mockPhosphor(),
);

// TG-938: the common line weight of the icons is regular.
describe('ReloadFailedAlert, icon (TG-938)', () => {
  it('draws the warning in regular weight, not filled', async () => {
    await render(<ReloadFailedAlert code="network_error" />);

    expect(weightOf('WarningCircle')).toBe('regular');
  });
});
