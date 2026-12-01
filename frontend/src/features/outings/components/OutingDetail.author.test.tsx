import { fireEvent, render, screen } from '@testing-library/react-native';

import { myOuting, otherOuting } from '../../../../__mocks__/outings';
import type { Outing } from '../api/outings';
import { OutingDetail } from './OutingDetail';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('../../events/hooks/useEvents', () => ({ useMapEvents: () => ({ data: { all: [] } }) }));

async function renderDetail(outing: Outing, isAuthor: boolean) {
  await render(
    <OutingDetail outing={outing} isAuthor={isAuthor} onEdit={jest.fn()} onDelete={jest.fn()} />,
  );
}

beforeEach(() => mockPush.mockClear());

describe('OutingDetail: the organiser is a link to their profile (TG-669 criterion 1)', () => {
  it('links the name of the organiser to their public profile', async () => {
    await renderDetail(myOuting, false);

    await fireEvent.press(screen.getByRole('link', { name: 'Raquel' }));

    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/users/[id]',
      params: { id: myOuting.author.id },
    });
  });

  it('links an organiser with no name under the generic one', async () => {
    await renderDetail(otherOuting, false);

    expect(screen.getByRole('link', { name: 'Una usuària de Perseida' })).toBeOnTheScreen();
  });

  it('shows my own name as plain text when I organise it', async () => {
    await renderDetail(myOuting, true);

    expect(screen.getByText('Raquel')).toBeOnTheScreen();
    expect(screen.queryByRole('link')).toBeNull();
  });
});
