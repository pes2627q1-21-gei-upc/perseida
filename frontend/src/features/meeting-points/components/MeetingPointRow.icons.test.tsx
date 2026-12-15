import { render } from '@testing-library/react-native';

import { weightOf } from '../../../../__mocks__/phosphorIcons';
import { spotwiseLibrary, unvotedCafe } from '../../../../__mocks__/meetingPoints';
import { MeetingPointRow } from './MeetingPointRow';

jest.mock('phosphor-react-native', () =>
  jest.requireActual('../../../../__mocks__/phosphorIcons').mockPhosphor(),
);

// TG-938 (review): a row draws its icon in regular, like ZoneRow; duotone is for big empty-state art.
describe('MeetingPointRow, icon weight (TG-938)', () => {
  it.each([
    ['Books', spotwiseLibrary],
    ['Coffee', unvotedCafe],
    ['MapPin', { ...unvotedCafe, type: 'other' as const }],
  ])('draws %s in regular', async (name, point) => {
    await render(<MeetingPointRow point={point} />);

    expect(weightOf(name)).toBe('regular');
  });
});
