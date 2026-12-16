import { render } from '@testing-library/react-native';

import { weightOf } from '../../../../__mocks__/phosphorIcons';
import { MessageComposer } from './MessageComposer';

jest.mock('phosphor-react-native', () =>
  jest.requireActual('../../../../__mocks__/phosphorIcons').mockPhosphor(),
);

// TG-938: the common line weight of the icons is regular.
describe('MessageComposer, icon (TG-938)', () => {
  it('draws the send plane in regular weight, not filled', async () => {
    await render(<MessageComposer onSend={jest.fn()} />);

    expect(weightOf('PaperPlaneRight')).toBe('regular');
  });
});
