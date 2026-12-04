import { fireEvent, render, screen } from '@testing-library/react-native';
import * as ReactNative from 'react-native';
import { StyleSheet } from 'react-native';

import { spacing } from '../../../../shared/theme';
import { gridColumns, InstrumentGrid, type InstrumentGroup, MIN_CELL } from './InstrumentGrid';

const card = (key: string, featured = false) => ({
  key,
  label: `label-${key}`,
  valueText: key,
  unitText: null,
  a11yLabel: `label-${key}: ${key}`,
  featured,
});

const groups: InstrumentGroup[] = [
  { key: 'g1', heading: 'Dades tècniques', cards: [card('a', true), card('b'), card('c')] },
  { key: 'g2', heading: null, cards: [card('d')] },
];

async function measure(width: number) {
  await fireEvent(screen.getByTestId('instrument-grid'), 'layout', {
    nativeEvent: { layout: { width, height: 0 } },
  });
}

const cellWidth = (key: string) =>
  StyleSheet.flatten(screen.getByTestId(`instrument-cell-${key}`).props.style).width;

afterEach(() => {
  jest.restoreAllMocks();
});

describe('gridColumns', () => {
  it('is 1 below two cells and their gap, and 2 from there', () => {
    expect(gridColumns(MIN_CELL * 2 + spacing.md - 1)).toBe(1);
    expect(gridColumns(MIN_CELL * 2 + spacing.md)).toBe(2);
  });

  it('never goes over two columns, and never under one', () => {
    expect(gridColumns(MIN_CELL * 6)).toBe(2);
    expect(gridColumns(0)).toBe(1);
  });

  it('the minimum cell comes from the spacing tokens', () => {
    expect(MIN_CELL).toBe(spacing.xxl * 3);
  });
});

describe('InstrumentGrid', () => {
  it('names each group with a heading, and skips the heading of a group without one', async () => {
    await render(<InstrumentGrid groups={groups} />);

    expect(screen.getAllByRole('header')).toHaveLength(1);
    expect(screen.getByRole('header', { name: 'Dades tècniques' })).toBeOnTheScreen();
  });

  it('renders every card, each one reachable by its label', async () => {
    await render(<InstrumentGrid groups={groups} />);

    for (const key of ['a', 'b', 'c', 'd']) {
      expect(screen.getByLabelText(`label-${key}: ${key}`)).toBeOnTheScreen();
    }
  });

  it('lays two cards per row on a phone and the featured one across the whole row', async () => {
    await render(<InstrumentGrid groups={groups} />);

    await measure(328);

    expect(cellWidth('b')).toBe((328 - spacing.md) / 2);
    expect(cellWidth('c')).toBe((328 - spacing.md) / 2);
    expect(cellWidth('a')).toBe(328);
  });

  it('TG-55: uses the 200% system font scale when choosing a column count', async () => {
    const dimensions = jest.spyOn(ReactNative, 'useWindowDimensions').mockReturnValue({
      width: 390,
      height: 844,
      scale: 1,
      fontScale: 2,
    });

    await render(<InstrumentGrid groups={groups} />);

    await measure(328);

    expect(dimensions).toHaveBeenCalled();
    expect(cellWidth('b')).toBe(328);
  });

  it('falls to one column when there is no room for two', async () => {
    await render(<InstrumentGrid groups={groups} />);

    await measure(288);

    expect(cellWidth('b')).toBe(288);
  });

  it('is one column until it has been measured', async () => {
    await render(<InstrumentGrid groups={groups} />);

    expect(cellWidth('b')).toBe('100%');
  });

  it('renders nothing without groups', async () => {
    await render(<InstrumentGrid groups={[]} />);

    expect(screen.queryByRole('header')).toBeNull();
  });
});
