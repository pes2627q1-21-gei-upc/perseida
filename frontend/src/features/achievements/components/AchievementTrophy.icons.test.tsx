import { render } from '@testing-library/react-native';

import { achievement } from '../../../../__mocks__/achievements';
import { weightOf } from '../../../../__mocks__/phosphorIcons';
import { AchievementTrophy } from './AchievementTrophy';

jest.mock('phosphor-react-native', () =>
  jest.requireActual('../../../../__mocks__/phosphorIcons').mockPhosphor(),
);

// TG-938: the common line weight of the icons is regular.
describe('AchievementTrophy, icon (TG-938)', () => {
  it('draws the lock of a locked achievement in regular weight, not bold', async () => {
    const pending = achievement({ code: 'lluna_plena', name: 'Lluna plena', current: 3, goal: 14 });

    await render(<AchievementTrophy achievement={pending} onPress={jest.fn()} />);

    expect(weightOf('LockSimpleIcon')).toBe('regular');
  });
});
