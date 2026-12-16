import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { myOuting, otherOuting } from '../../../../__mocks__/outings';
import { OutingList } from './OutingList';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
const mockOpenUserCard = jest.fn();
jest.mock('../../follows/components/UserQuickCardProvider', () => ({
  useUserQuickCard: () => ({ openUserCard: mockOpenUserCard }),
}));
jest.mock('../../events/hooks/useEvents', () => ({ useMapEvents: () => ({ data: { all: [] } }) }));

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

async function renderList(onSelect = jest.fn(), currentUserId?: string) {
  await render(
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <OutingList
        outings={[myOuting, otherOuting]}
        label="Sortides"
        onSelect={onSelect}
        currentUserId={currentUserId}
      />
    </SafeAreaProvider>,
  );
  return onSelect;
}

beforeEach(() => {
  mockPush.mockClear();
  mockOpenUserCard.mockClear();
});

describe('OutingList: the organiser is a link to their profile (TG-669 criterion 1)', () => {
  it('opens the quick card of the organiser from their name, not the outing (TG-62)', async () => {
    const onSelect = await renderList();

    await fireEvent.press(screen.getByRole('button', { name: 'Raquel' }));

    expect(mockOpenUserCard).toHaveBeenCalledWith(
      { id: myOuting.author.id, name: 'Raquel' },
      expect.anything(),
    );
    expect(mockPush).not.toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('keeps the link out of the button of the row, as a link cannot live inside a button', async () => {
    await renderList();

    const [row] = screen.getAllByRole('button');
    expect(within(row).queryByRole('button', { name: 'Raquel' })).toBeNull();
  });
});

describe('OutingList: my own name is plain text (TG-669 criterion 1)', () => {
  it('shows my name as plain text and keeps the link on the name of others', async () => {
    await renderList(jest.fn(), myOuting.author.id);

    expect(screen.getByText('Raquel')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Raquel' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Una usuària de Perseida' })).toBeOnTheScreen();
  });

  it('links every organiser while it is not known who I am', async () => {
    await renderList(jest.fn(), undefined);

    expect(
      screen.getAllByRole('button', { name: /^(Raquel|Una usuària de Perseida)$/ }),
    ).toHaveLength(2);
  });
});
