import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { Switch, View } from 'react-native';

import { GelChip, GelSegmented } from '../../../shared/ui';
import { EventSearchFiltersProvider, useEventSearchFilters } from './EventSearchFiltersContext';

function FilterProbe({ name }: { name: string }) {
  const filters = useEventSearchFilters();
  return (
    <View testID={`${name}-filters`}>
      <GelChip
        label={`${name} lunar`}
        selected={filters.categories.includes('lunar')}
        onPress={() => filters.toggleCategory('lunar')}
      />
      <GelSegmented
        kind="choice"
        accessibilityLabel={`${name} range`}
        value={String(filters.range)}
        onChange={(value) => filters.setRange(Number(value) as 7 | 30 | 90)}
        options={[
          { value: '7', label: `${name} 7 days` },
          { value: '30', label: `${name} 30 days` },
          { value: '90', label: `${name} 90 days` },
        ]}
      />
      <Switch
        accessibilityLabel={`${name} nearby`}
        value={filters.nearOn}
        onValueChange={filters.setNearOn}
      />
    </View>
  );
}

describe('shared Agenda and Map event filters', () => {
  it('shares category, date range and nearby selection between routes', async () => {
    await render(
      <EventSearchFiltersProvider>
        <FilterProbe name="Agenda" />
        <FilterProbe name="Map" />
      </EventSearchFiltersProvider>,
    );

    const agenda = screen.getByTestId('Agenda-filters');
    const map = screen.getByTestId('Map-filters');
    await fireEvent.press(within(agenda).getByRole('checkbox', { name: 'Agenda lunar' }));
    await fireEvent.press(within(agenda).getByRole('radio', { name: 'Agenda 7 days' }));

    expect(within(map!).getByRole('checkbox', { name: 'Map lunar', checked: true })).toBeTruthy();
    expect(within(map!).getByRole('radio', { name: 'Map 7 days', checked: true })).toBeTruthy();

    await fireEvent(
      within(agenda).getByRole('switch', { name: 'Agenda nearby' }),
      'valueChange',
      true,
    );
    expect(within(map!).getByRole('switch', { name: 'Map nearby' }).props.value).toBe(true);
  });
});
