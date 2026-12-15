import { render, screen } from '@testing-library/react-native';

import { iconProps } from '../../../../__mocks__/phosphorIcons';
import { iconSizes } from '../../../shared/theme';
import { OutingActionBar } from './OutingActionBar';

jest.mock('phosphor-react-native', () =>
  jest.requireActual('../../../../__mocks__/phosphorIcons').mockPhosphor(),
);

// TG-938: the calendar action uses the CalendarPlus of phosphor, as the rest of the icons.
describe('OutingActionBar, calendar icon (TG-938)', () => {
  it('draws the calendar action with the CalendarPlus icon of phosphor, at the lg size', async () => {
    await render(<OutingActionBar onAddToCalendar={jest.fn()} />);

    expect(iconProps('CalendarPlus').size).toBe(iconSizes.lg);
    expect(screen.queryByTestId('calendar-grid-icon', { includeHiddenElements: true })).toBeNull();
  });
});
