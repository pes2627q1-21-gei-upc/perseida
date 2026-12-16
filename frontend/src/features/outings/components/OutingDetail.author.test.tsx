import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { myOuting, otherOuting } from '../../../../__mocks__/outings';
import { colors, typography } from '../../../shared/theme';
import type { Outing } from '../api/outings';
import { OutingDetail } from './OutingDetail';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
const mockOpenUserCard = jest.fn();
jest.mock('../../follows/components/UserQuickCardProvider', () => ({
  useUserQuickCard: () => ({ openUserCard: mockOpenUserCard }),
}));
jest.mock('../../events/hooks/useEvents', () => ({ useMapEvents: () => ({ data: { all: [] } }) }));

async function renderDetail(outing: Outing, isAuthor: boolean) {
  await render(
    <OutingDetail outing={outing} isAuthor={isAuthor} onEdit={jest.fn()} onDelete={jest.fn()} />,
  );
}

beforeEach(() => {
  mockPush.mockClear();
  mockOpenUserCard.mockClear();
});

describe('OutingDetail: the organiser is a link to their profile (TG-669 criterion 1)', () => {
  it('opens the quick card of the organiser from their name (TG-62)', async () => {
    await renderDetail(myOuting, false);

    await fireEvent.press(screen.getByRole('button', { name: 'Raquel' }));

    expect(mockOpenUserCard).toHaveBeenCalledWith(
      { id: myOuting.author.id, name: 'Raquel' },
      expect.anything(),
    );
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('links an organiser with no name under the generic one', async () => {
    await renderDetail(otherOuting, false);

    expect(screen.getByRole('button', { name: 'Una usuària de Perseida' })).toBeOnTheScreen();
  });

  it('shows my own name as plain text when I organise it', async () => {
    await renderDetail(myOuting, true);

    expect(screen.getByText('Raquel')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Raquel' })).toBeNull();
  });
});

describe('OutingDetail: how the organiser is shown (TG-669)', () => {
  it.each([
    ['a link', false],
    ['plain text', true],
  ])('shows the name as %s in the body type and the primary colour', async (_how, isAuthor) => {
    await renderDetail(myOuting, isAuthor);

    expect(screen.getByText('Raquel')).toHaveStyle({
      ...typography.body,
      color: colors.dia.text.primary,
    });
  });

  it('keeps the link as wide as its name, not stretched across the row', async () => {
    await renderDetail(myOuting, false);

    const link = screen.getByRole('button', { name: 'Raquel' });
    // The wrapper of the value is the parent of the link: it aligns to the start.
    expect(StyleSheet.flatten(link.parent?.props.style)).toMatchObject({
      alignItems: 'flex-start',
    });
  });
});
