import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { MapControls } from './MapControls';

jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  ...jest.requireActual('../../../../__mocks__/react-native-reanimated'),
}));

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
  width = SAFE_AREA.frame.width,
) {
  return render(
    <SafeAreaProvider initialMetrics={{ ...SAFE_AREA, frame: { ...SAFE_AREA.frame, width } }}>
      <MapControls
        {...{
          categories: [],
          onCategoryToggle: jest.fn(),
          range: 30,
          onRangeChange: jest.fn(),
          nearOn: false,
          onNearChange: jest.fn(),
          onUseLocation: jest.fn(),
          locationStatus: 'idle',
          nearDisabled: false,
          favoritesOnly: false,
          onFavoritesChange: jest.fn(),
          favoritesDisabled: false,
        }}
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

  it('TG-867 wraps the map filter choices at a narrow viewport', async () => {
    await renderControls({}, 360);

    const group = screen.getByLabelText('Mostra');
    const optionFlexGrow = screen
      .getAllByRole('radio')
      .map((option) => StyleSheet.flatten(option.props.style).flexGrow);
    expect({
      flexWrap: StyleSheet.flatten(group.props.style).flexWrap,
      optionFlexGrow,
    }).toEqual({ flexWrap: 'wrap', optionFlexGrow: [1, 1, 1, 1] });
  });

  it('reports the filter the user picks', async () => {
    const onFilterChange = jest.fn();
    await renderControls({ onFilterChange });

    await fireEvent.press(screen.getByRole('radio', { name: 'Actius' }));

    expect(onFilterChange).toHaveBeenCalledWith('active');
  });

  it('TG-867 shows a focus ring on the filter disclosure only while focused', async () => {
    await renderControls();

    const disclosure = screen.getByRole('button', { name: 'Filtres' });
    const focusRing = () =>
      StyleSheet.flatten(screen.getByRole('button', { name: 'Filtres' }).props.style)?.boxShadow;

    expect(focusRing()).toBeUndefined();
    await fireEvent(disclosure, 'focus');
    expect(focusRing()).toBeDefined();

    await fireEvent(disclosure, 'blur');
    expect(focusRing()).toBeUndefined();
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

  it('sits above the home indicator and fills the side margins', async () => {
    await renderControls();

    const bar = StyleSheet.flatten(screen.getByTestId('map-controls').props.style);
    expect(bar).toMatchObject({ paddingBottom: 34 + 8, paddingLeft: 0, paddingRight: 0 });
    expect(bar.position).toBeUndefined();
    expect(
      StyleSheet.flatten(screen.getByTestId('map-controls-content').props.style),
    ).toMatchObject({ paddingLeft: 4, paddingRight: 6 });
  });

  it('TG-867 scrolls expanded controls within a viewport-sized panel', async () => {
    await renderControls();
    await fireEvent.press(screen.getByRole('button', { name: 'Filtres' }));

    const scroll = screen.getByTestId('map-advanced-filters-scroll');
    expect(StyleSheet.flatten(scroll.props.style).maxHeight).toBeGreaterThan(0);
    expect(scroll.props.scrollEnabled).not.toBe(false);
  });

  it.each([
    { name: 'narrow phone', width: 360 },
    { name: 'wide screen', width: 1280 },
  ])('TG-867 criterion 2 fills the available width at a $name viewport', async ({ width }) => {
    await renderControls({}, width);

    const panel = StyleSheet.flatten(screen.getByTestId('map-controls-panel').props.style);
    expect(panel.width).toBe('100%');
    expect(panel.maxWidth).toBeUndefined();
    expect(panel.alignSelf).not.toBe('flex-start');
  });
});

// Regression (TG-968): a label that wraps stuck to the left of its button.
describe('MapControls: wrapped label (TG-968)', () => {
  it('centres its label', async () => {
    await renderControls();
    const disclosure = screen.getByRole('button', { name: 'Filtres' });

    expect(StyleSheet.flatten(within(disclosure).getByText('Filtres').props.style).textAlign).toBe(
      'center',
    );
  });
});
