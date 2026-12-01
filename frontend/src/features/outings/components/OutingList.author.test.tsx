import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { myOuting, otherOuting } from '../../../../__mocks__/outings';
import { OutingList } from './OutingList';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('../../events/hooks/useEvents', () => ({ useMapEvents: () => ({ data: { all: [] } }) }));

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

async function renderList(onSelect = jest.fn()) {
  await render(
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <OutingList outings={[myOuting, otherOuting]} label="Sortides" onSelect={onSelect} />
    </SafeAreaProvider>,
  );
  return onSelect;
}

beforeEach(() => mockPush.mockClear());

describe('OutingList: the organiser is a link to their profile (TG-669 criterion 1)', () => {
  it('links the name of the organiser to their public profile, not to the outing', async () => {
    const onSelect = await renderList();

    await fireEvent.press(screen.getByRole('link', { name: 'Raquel' }));

    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/users/[id]',
      params: { id: myOuting.author.id },
    });
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('keeps the link out of the button of the row, as a link cannot live inside a button', async () => {
    await renderList();

    const [row] = screen.getAllByRole('button');
    expect(within(row).queryByRole('link')).toBeNull();
  });
});
