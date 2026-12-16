import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { launchEvent, lunarEvent, meteorShowerEvent } from '../../../../__mocks__/events';
import { myOuting, otherOuting } from '../../../../__mocks__/outings';
import { colors, touch, typography } from '../../../shared/theme';
import { classifyEvents } from '../../events/classifyEvents';
import { formatDateTime } from '../formatOuting';
import { OutingList } from './OutingList';

const mockEvents = classifyEvents([meteorShowerEvent], [launchEvent, lunarEvent]);
jest.mock('../../events/hooks/useEvents', () => ({
  useMapEvents: () => ({ data: mockEvents }),
}));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const { primary, secondary } = colors.dia.text;

const TOUCH = {
  nativeEvent: { touches: [], changedTouches: [], target: 1, timestamp: 0 },
  persist: () => undefined,
};

async function renderList() {
  await render(
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <OutingList outings={[myOuting, otherOuting]} label="Sortides" onSelect={jest.fn()} />
    </SafeAreaProvider>,
  );
}

describe('OutingList: reading of the rows (TG-669)', () => {
  it('names a row with no event by title and date, without repeating the organiser', async () => {
    await renderList();

    const when = formatDateTime(otherOuting.starts_at, 'ca');
    expect(
      screen.getByRole('button', {
        name: `${otherOuting.title}, ${when}`,
      }),
    ).toBeOnTheScreen();
  });

  it('gives each outing row a touch target of at least 48 dp', async () => {
    await renderList();

    const rows = screen.getAllByRole('button').filter((button) => {
      const label = String(button.props.accessibilityLabel);
      return [myOuting.title, otherOuting.title].some((title) => label.startsWith(`${title}, `));
    });

    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row).toHaveStyle({ minHeight: touch.min });
    }
  });

  it('dims the row while it is pressed', async () => {
    await renderList();
    const [row] = screen.getAllByRole('button');

    expect(row).toHaveStyle({ opacity: 1 });
    await fireEvent(row, 'responderGrant', TOUCH);
    expect(row).toHaveStyle({ opacity: 0.7 });
  });
});

describe('OutingList: text on the glass (TG-669, WCAG 1.4.3)', () => {
  it('shows the title strong and in the primary colour', async () => {
    await renderList();

    expect(screen.getByText(myOuting.title)).toHaveStyle({
      ...typography.bodyStrong,
      color: primary,
    });
  });

  it('shows the date and the event as secondary captions', async () => {
    await renderList();

    const when = formatDateTime(myOuting.starts_at, 'ca');
    expect(screen.getAllByText(when)[0]).toHaveStyle({ ...typography.caption, color: secondary });
    expect(screen.getByText(`Esdeveniment: ${meteorShowerEvent.title}`)).toHaveStyle({
      ...typography.caption,
      color: secondary,
    });
  });

  it('shows the organiser label and the name as secondary captions, the name underlined', async () => {
    await renderList();

    expect(screen.getAllByText('Organitza:')[0]).toHaveStyle({
      ...typography.caption,
      color: secondary,
    });
    expect(screen.getByText('Raquel')).toHaveStyle({
      ...typography.caption,
      color: secondary,
      textDecorationLine: 'underline',
    });
  });
});
