import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { readingMaxWidth } from '../../../shared/theme';
import { MapControls } from './MapControls';

// An iPhone with a home indicator: safe areas at the bottom and the sides.
const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 4, right: 6, bottom: 34 },
};

async function renderControls(
  props: Partial<{
    onFilterChange: jest.Mock;
    outingsWarning: string;
  }> = {},
) {
  return render(
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <MapControls
        filter="all"
        onFilterChange={props.onFilterChange ?? jest.fn()}
        outingsWarning={props.outingsWarning}
      />
    </SafeAreaProvider>,
  );
}

describe('MapControls', () => {
  // TG-728: the list of the events is in the Agenda; the map has no Map | List switch.
  it('has no Map | List switch, only the filter', async () => {
    await renderControls();

    expect(screen.queryByLabelText('Vista')).toBeNull();
    expect(screen.queryAllByRole('tab')).toEqual([]);
    expect(screen.getByLabelText('Mostra')).toBeTruthy();
  });

  it('offers the active, upcoming, outings and all filter as a choice of four (criterion 2, TG-646)', async () => {
    await renderControls();

    expect(screen.getByLabelText('Mostra').props.accessibilityRole).toBe('radiogroup');
    expect(screen.getAllByRole('radio').map((radio) => radio.props.accessibilityLabel)).toEqual([
      'Actius',
      'Futurs',
      'Sortides',
      'Tots',
    ]);
    expect(screen.getByRole('radio', { name: 'Tots', checked: true })).toBeTruthy();
  });

  it('reports the filter the user picks', async () => {
    const onFilterChange = jest.fn();
    await renderControls({ onFilterChange });

    await fireEvent.press(screen.getByRole('radio', { name: 'Actius' }));

    expect(onFilterChange).toHaveBeenCalledWith('active');
  });

  it('reports the Outings filter (TG-646 criterion 2)', async () => {
    const onFilterChange = jest.fn();
    await renderControls({ onFilterChange });

    await fireEvent.press(screen.getByRole('radio', { name: 'Sortides' }));

    expect(onFilterChange).toHaveBeenCalledWith('outings');
  });

  it('says in its panel, as an alert, the warning it is given, only when so (TG-646 criterion 5)', async () => {
    const view = await renderControls({ outingsWarning: 'Sessió caducada de prova' });

    const warning = within(screen.getByTestId('map-controls-panel')).getByText(
      'Sessió caducada de prova',
    );
    expect(warning.props.accessibilityRole).toBe('alert');
    expect(screen.getByRole('alert')).toBe(warning);
    await view.unmount();

    await renderControls();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('sits above the home indicator, between the side margins', async () => {
    await renderControls();

    const bar = StyleSheet.flatten(screen.getByTestId('map-controls').props.style);
    expect(bar).toMatchObject({ paddingBottom: 34 + 8, paddingLeft: 4 + 16, paddingRight: 6 + 16 });
    expect(bar.position).toBeUndefined();
    const panel = StyleSheet.flatten(screen.getByTestId('map-controls-panel').props.style);
    expect(panel).toMatchObject({ maxWidth: readingMaxWidth });
  });

  it('aligns the panel to the left, at its own width, with the margin of the screen (TG-647)', async () => {
    await renderControls();

    const bar = StyleSheet.flatten(screen.getByTestId('map-controls').props.style);
    const panel = StyleSheet.flatten(screen.getByTestId('map-controls-panel').props.style);
    expect(panel.alignSelf).toBe('flex-start');
    expect(panel.width).toBeUndefined();
    expect(bar.alignItems).not.toBe('center');
    // The left margin is spacing.md (16) beside the safe area.
    expect(bar.paddingLeft).toBe(4 + 16);
  });
});
