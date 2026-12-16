import { render, screen } from '@testing-library/react-native';
import { StyleSheet, Text, View } from 'react-native';

import { typography } from '../../../../shared/theme';
import { InstrumentCard } from './InstrumentCard';

// Decorative content is hidden from the screen reader: the tests look into it all the same.
const HIDDEN = { includeHiddenElements: true };

function StubIcon() {
  return <View testID="stub-icon" />;
}

describe('InstrumentCard', () => {
  it('is one element that says what the label says, not what is drawn', async () => {
    await render(
      <InstrumentCard
        label="Distància"
        valueText="384.400"
        unitText="km"
        a11yLabel="Distància: 384.400 quilòmetres"
      />,
    );

    expect(screen.getByLabelText('Distància: 384.400 quilòmetres')).toBeOnTheScreen();
    // What is drawn is not read a second time.
    expect(screen.queryByText('Distància')).toBeNull();
    expect(screen.getByText('Distància', HIDDEN)).toBeOnTheScreen();
    expect(screen.getByText('384.400', HIDDEN)).toBeOnTheScreen();
    expect(screen.getByText('km', HIDDEN)).toBeOnTheScreen();
  });

  it('shows the value in the headline size', async () => {
    await render(
      <InstrumentCard
        label="Magnitud"
        valueText="1,012"
        unitText={null}
        a11yLabel="Magnitud: 1,012"
      />,
    );

    expect(StyleSheet.flatten(screen.getByText('1,012', HIDDEN).props.style).fontSize).toBe(
      typography.headline.fontSize,
    );
  });

  it('lets a long word with no spaces break instead of being cut by the card', async () => {
    await render(
      <InstrumentCard
        label="Tipus de missió"
        valueText="Government/Top-Secret"
        unitText={null}
        a11yLabel="Tipus de missió: Government/Top-Secret"
      />,
    );

    const value = screen.getByText('Government/Top-Secret', HIDDEN);
    expect(StyleSheet.flatten(value.props.style).wordBreak).toBe('break-word');
    // The body can shrink under its content: without it the long word pushes past the card.
    const body = value.parent?.parent;
    expect(StyleSheet.flatten(body?.props.style).minWidth).toBe(0);
  });

  it('shows no unit when it has none', async () => {
    await render(
      <InstrumentCard
        label="Magnitud"
        valueText="1,012"
        unitText={null}
        a11yLabel="Magnitud: 1,012"
      />,
    );

    expect(screen.getByText('1,012', HIDDEN).children).toEqual(['1,012']);
  });

  it('shows the unit after the value', async () => {
    await render(
      <InstrumentCard label="Distància" valueText="384" unitText="km" a11yLabel="Distància: 384" />,
    );

    expect(screen.getByText('384', HIDDEN)).toBeOnTheScreen();
    expect(screen.getByText('km', HIDDEN)).toBeOnTheScreen();
  });

  it('shows a dash for a value that is missing, and the screen reader never says "dash"', async () => {
    await render(
      <InstrumentCard
        label="Distància"
        valueText={null}
        unitText="km"
        a11yLabel="Distància: no disponible"
      />,
    );

    expect(screen.getByLabelText('Distància: no disponible')).toBeOnTheScreen();
    expect(screen.queryByText('—')).toBeNull();
    expect(screen.getByText('—', HIDDEN)).toBeOnTheScreen();
    // No unit after a dash.
    expect(screen.queryByText(/km/, HIDDEN)).toBeNull();
  });

  it('keeps a zero as a value', async () => {
    await render(<InstrumentCard label="ZHR" valueText="0" unitText={null} a11yLabel="ZHR: 0" />);

    expect(screen.getByText('0', HIDDEN)).toBeOnTheScreen();
    expect(screen.queryByText('—', HIDDEN)).toBeNull();
  });

  it('wears its icon, decorative', async () => {
    await render(
      <InstrumentCard
        label="Distància"
        valueText="1"
        unitText={null}
        a11yLabel="Distància: 1"
        icon={StubIcon}
      />,
    );

    expect(screen.getByTestId('stub-icon', HIDDEN)).toBeOnTheScreen();
    expect(screen.queryByTestId('stub-icon')).toBeNull();
  });

  it('has no icon tile without an icon', async () => {
    await render(<InstrumentCard label="a" valueText="1" unitText={null} a11yLabel="a: 1" />);

    expect(screen.queryByTestId('instrument-icon', HIDDEN)).toBeNull();
  });

  it('a featured card wears the display size and its accessory, which is also decorative', async () => {
    await render(
      <InstrumentCard
        label="Il·luminació"
        valueText="98 %"
        unitText={null}
        a11yLabel="Il·luminació: 98 per cent"
        featured
        accessory={<Text>disc</Text>}
      />,
    );

    expect(StyleSheet.flatten(screen.getByText('98 %', HIDDEN).props.style).fontSize).toBe(
      typography.display.fontSize,
    );
    expect(screen.getByText('disc', HIDDEN)).toBeOnTheScreen();
    expect(screen.queryByText('disc')).toBeNull();
  });

  it('uses tabular figures for the value, so the digits do not dance', async () => {
    await render(<InstrumentCard label="a" valueText="11" unitText={null} a11yLabel="a: 11" />);

    expect(StyleSheet.flatten(screen.getByText('11', HIDDEN).props.style).fontVariant).toEqual([
      'tabular-nums',
    ]);
  });

  it('writes the caption under the reading, hidden from the screen reader like the rest', async () => {
    await render(
      <InstrumentCard
        label="Durada"
        valueText="4 min"
        unitText={null}
        caption="No és el temps de totalitat"
        a11yLabel="Durada: 4 min, No és el temps de totalitat"
      />,
    );

    expect(screen.queryByText('No és el temps de totalitat')).toBeNull();
    expect(screen.getByText('No és el temps de totalitat', HIDDEN)).toBeOnTheScreen();
  });

  it('has no caption line without a caption', async () => {
    await render(
      <InstrumentCard
        label="Durada"
        valueText="4 min"
        unitText={null}
        caption={null}
        a11yLabel="Durada: 4 min"
      />,
    );

    expect(screen.queryByTestId('instrument-caption', HIDDEN)).toBeNull();
  });
});
