import { useState } from 'react';
import { type LayoutChangeEvent, StyleSheet, View, useWindowDimensions } from 'react-native';

import { spacing } from '../../../../shared/theme';
import { InstrumentCard, type InstrumentCardProps } from './InstrumentCard';
import { SectionHeading } from './SectionHeading';

/** The narrowest a card is allowed to be, from the spacing scale. */
export const MIN_CELL = spacing.xxl * 3;
const MAX_COLUMNS = 2;

/** Two columns when two cells and their gap fit at the user's current text scale. */
export function gridColumns(width: number, fontScale = 1) {
  const minimumCellWidth = MIN_CELL * fontScale;
  const fit = Math.floor((width + spacing.md) / (minimumCellWidth + spacing.md));
  return Math.min(MAX_COLUMNS, Math.max(1, fit));
}

export interface InstrumentGroup {
  key: string;
  /** Title of the section, or `null` for a group without one. */
  heading: string | null;
  cards: (InstrumentCardProps & { key: string })[];
}

function cellWidth(width: number | null, columns: number, featured: boolean) {
  if (width === null) return '100%';
  if (featured) return width;
  return (width - spacing.md * (columns - 1)) / columns;
}

/**
 * The instruments of an event in groups, each with its heading. It measures itself, not the
 * window, so it is right inside the reading column; a featured card takes the whole row.
 */
export function InstrumentGrid({ groups }: { groups: InstrumentGroup[] }) {
  const { fontScale } = useWindowDimensions();
  const [width, setWidth] = useState<number | null>(null);
  const columns = gridColumns(width ?? 0, fontScale);

  return (
    <View
      testID="instrument-grid"
      style={styles.grid}
      onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}
    >
      {groups.map((group) => (
        <View key={group.key} style={styles.group}>
          {group.heading !== null && <SectionHeading title={group.heading} />}
          <View style={styles.cards}>
            {group.cards.map(({ key, ...card }) => (
              <View
                key={key}
                testID={`instrument-cell-${key}`}
                style={[styles.cell, { width: cellWidth(width, columns, card.featured === true) }]}
              >
                <InstrumentCard {...card} />
              </View>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

// Purely visual styles from theme tokens, left out of mutation testing (convencions/testing.md).
// Stryker disable all
const styles = StyleSheet.create({
  grid: { gap: spacing.lg },
  group: { gap: spacing.md },
  cards: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  // The card inside grows to the height of its row, so a row is even.
  cell: { flexDirection: 'column' },
});
// Stryker restore all
