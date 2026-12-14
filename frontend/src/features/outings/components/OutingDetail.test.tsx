import { fireEvent, render, screen, within } from '@testing-library/react-native';

import { launchEvent, lunarEvent, meteorShowerEvent } from '../../../../__mocks__/events';
import { classifyEvents } from '../../events/classifyEvents';
import { libraryOuting, myOuting, otherOuting } from '../../../../__mocks__/outings';
import { typography } from '../../../shared/theme';
import { colors } from '../../../shared/theme/colors';
import type { Outing } from '../api/outings';
import { formatCoordinate, formatDateTime } from '../formatOuting';
import { OutingDetail } from './OutingDetail';

// The title of the event comes from the events of the map, which have their own tests.
const mockEvents = classifyEvents([meteorShowerEvent], [launchEvent, lunarEvent]);
jest.mock('../../events/hooks/useEvents', () => ({
  useMapEvents: () => ({ data: mockEvents }),
}));

const coordinatesOf = ({ location }: Outing) =>
  `${formatCoordinate(location.latitude, 'ca')} · ${formatCoordinate(location.longitude, 'ca')}`;

async function renderDetail(outing: Outing = myOuting, isAuthor = true) {
  const onEdit = jest.fn();
  const onDelete = jest.fn();
  await render(
    <OutingDetail outing={outing} isAuthor={isAuthor} onEdit={onEdit} onDelete={onDelete} />,
  );
  return { onEdit, onDelete };
}

describe('OutingDetail', () => {
  it('shows the title as a header and the description', async () => {
    await renderDetail();

    expect(screen.getByRole('header', { name: myOuting.title })).toBeOnTheScreen();
    expect(screen.getByText(myOuting.description)).toBeOnTheScreen();
  });

  it('leaves the description out when it is empty', async () => {
    await renderDetail(otherOuting, false);

    expect(screen.queryByTestId('outing-description')).toBeNull();
  });

  it('shows the start, the end and the place with their labels', async () => {
    await renderDetail();

    expect(screen.getByText('Inici')).toBeOnTheScreen();
    expect(screen.getByText(formatDateTime(myOuting.starts_at, 'ca'))).toBeOnTheScreen();
    expect(screen.getByText('Fi')).toBeOnTheScreen();
    expect(screen.getByText(formatDateTime(myOuting.ends_at, 'ca'))).toBeOnTheScreen();
    expect(screen.getByText('Lloc')).toBeOnTheScreen();
    expect(screen.getByText(coordinatesOf(myOuting))).toBeOnTheScreen();
  });

  it('keeps everything about the outing and its buttons in one card (TG-868)', async () => {
    await renderDetail();

    // Tinted, so the light bar of actions stands out on it; the small labels in the dark colour,
    // the only one that reads on the tint.
    expect(screen.getByTestId('glass-panel')).toHaveStyle({
      backgroundColor: colors.dia.surface.glassAction,
    });
    expect(screen.getByText('Organitza')).toHaveStyle({ color: colors.dia.text.primary });
    const card = within(screen.getByTestId('glass-panel'));
    expect(card.getByRole('header', { name: myOuting.title })).toBeOnTheScreen();
    expect(card.getByText('Organitza')).toBeOnTheScreen();
    expect(card.getByRole('button', { name: 'Esborra' })).toBeOnTheScreen();
  });

  it('gives the author a bar with an icon and a name for each action, delete apart and in red', async () => {
    await renderDetail();

    expect(screen.getByTestId('outing-actions')).toHaveStyle({
      backgroundColor: colors.dia.surface.glassSolid,
    });
    const bar = within(screen.getByTestId('outing-actions'));
    expect(
      within(bar.getByRole('button', { name: 'Edita' })).getByTestId(
        /^phosphor-react-native-note-pencil-/,
      ),
    ).toBeOnTheScreen();
    expect(
      within(bar.getByRole('button', { name: 'Esborra' })).getByTestId(
        /^phosphor-react-native-trash-/,
      ),
    ).toBeOnTheScreen();
    // A groove in the bar: a very light grey line with a light one next to it.
    expect(bar.getByTestId('outing-actions-divider')).toHaveStyle({
      borderLeftColor: `${colors.dia.text.secondary}26`,
      borderRightColor: colors.dia.surface.glassBorder,
    });
    expect(bar.getByText('Esborra')).toHaveStyle({ color: colors.dia.state.danger });
    expect(bar.getByText('Edita')).toHaveStyle({ color: colors.dia.text.primary });
  });

  it('shows who organises it, with a fallback when the author has no name', async () => {
    await renderDetail();
    expect(screen.getByText('Organitza')).toBeOnTheScreen();
    expect(screen.getByText('Raquel')).toBeOnTheScreen();
  });

  it('says a Perseida user organises it when the author has no name', async () => {
    await renderDetail(otherOuting, false);

    expect(screen.getByText('Una usuària de Perseida')).toBeOnTheScreen();
  });

  it('gives the author the buttons to edit and to delete', async () => {
    const { onEdit, onDelete } = await renderDetail();

    await fireEvent.press(screen.getByRole('button', { name: 'Edita' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Esborra' }));

    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it('gives nobody else any button to change it', async () => {
    await renderDetail(myOuting, false);
    expect(screen.queryByTestId('outing-actions')).toBeNull();

    expect(screen.queryByRole('button', { name: 'Edita' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Esborra' })).toBeNull();
  });

  it('shows the event the outing is linked to, with its title', async () => {
    await renderDetail();

    expect(screen.getByText('Esdeveniment')).toBeOnTheScreen();
    expect(screen.getByText(meteorShowerEvent.title)).toBeOnTheScreen();
  });

  it('says the outing is linked to an event when its title is not known', async () => {
    await renderDetail({ ...myOuting, event_id: 'gone-event' });

    expect(screen.getByText('Esdeveniment')).toBeOnTheScreen();
    expect(screen.getByText('Sortida lligada a un esdeveniment')).toBeOnTheScreen();
  });

  it('shows nothing about an event when the outing has none', async () => {
    await renderDetail(otherOuting, false);

    expect(screen.queryByText('Esdeveniment')).toBeNull();
    expect(screen.queryByText('Sortida lligada a un esdeveniment')).toBeNull();
  });

  describe('the recommended local (TG-661)', () => {
    it('has its name and address under «Lloc», with the coordinates below them (TG-868)', async () => {
      await renderDetail(libraryOuting);

      const place = within(screen.getByTestId('outing-place'));
      expect(place.getByText('Lloc')).toBeOnTheScreen();
      expect(
        place.getByText('Biblioteca Sant Pau - Santa Creu, Carrer del Carme, 47'),
      ).toBeOnTheScreen();
      expect(place.getByText(coordinatesOf(libraryOuting))).toBeOnTheScreen();
      // Both lines of the place are written alike.
      expect(place.getByText(coordinatesOf(libraryOuting))).toHaveStyle({
        fontSize: typography.body.fontSize,
        color: colors.dia.text.primary,
      });
      expect(screen.getAllByText('Lloc')).toHaveLength(1);
      expect(screen.queryByText('Local')).toBeNull();
    });

    it('shows only the name when the address is empty', async () => {
      await renderDetail({ ...libraryOuting, place: { name: "Espai d'estudi", address: '' } });

      expect(screen.getByText("Espai d'estudi")).toBeOnTheScreen();
    });
  });
});
