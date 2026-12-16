import { fireEvent, render, screen } from '@testing-library/react-native';

import { type StyleProp, StyleSheet, type ViewStyle } from 'react-native';

import { colors, focusRingShadow } from '../theme';
import { GelSegmented } from './GelSegmented';

const OPTIONS = [
  { value: 'map', label: 'Mapa' },
  { value: 'list', label: 'Llista' },
] as const;

describe('GelSegmented', () => {
  it('shows each option as a tab of a named tab list', async () => {
    await render(
      <GelSegmented
        options={OPTIONS}
        value="map"
        onChange={jest.fn()}
        accessibilityLabel="Vista"
      />,
    );

    // A tab list is a container, not an accessibility element, so it is found by its label.
    expect(screen.getByLabelText('Vista').props.accessibilityRole).toBe('tablist');
    expect(screen.getAllByRole('tab').map((tab) => tab.props.accessibilityLabel)).toEqual([
      'Mapa',
      'Llista',
    ]);
  });

  it('announces which option is selected', async () => {
    await render(
      <GelSegmented
        options={OPTIONS}
        value="list"
        onChange={jest.fn()}
        accessibilityLabel="Vista"
      />,
    );

    expect(screen.getByRole('tab', { name: 'Llista', selected: true })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Mapa', selected: false })).toBeTruthy();
  });

  it('reports the option the user picks, but not the one already selected', async () => {
    const onChange = jest.fn();
    await render(
      <GelSegmented options={OPTIONS} value="map" onChange={onChange} accessibilityLabel="Vista" />,
    );

    await fireEvent.press(screen.getByRole('tab', { name: 'Mapa' }));
    await fireEvent.press(screen.getByRole('tab', { name: 'Llista' }));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('list');
  });

  it('gives each option a touch target of at least 48', async () => {
    await render(
      <GelSegmented
        options={OPTIONS}
        value="map"
        onChange={jest.fn()}
        accessibilityLabel="Vista"
      />,
    );

    for (const tab of screen.getAllByRole('tab')) {
      expect(tab).toHaveStyle({ minHeight: 48 });
    }
  });

  it('can be a choice of options instead of tabs, announced as checked', async () => {
    await render(
      <GelSegmented
        options={OPTIONS}
        value="list"
        onChange={jest.fn()}
        accessibilityLabel="Mostra"
        kind="choice"
      />,
    );

    expect(screen.getByLabelText('Mostra').props.accessibilityRole).toBe('radiogroup');
    expect(screen.getByRole('radio', { name: 'Llista', checked: true })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Mapa', checked: false })).toBeTruthy();
    expect(screen.queryAllByRole('tab')).toEqual([]);
  });

  it('TG-79 can let many options go onto another line on a narrow screen', async () => {
    await render(
      <GelSegmented
        options={OPTIONS}
        value="map"
        onChange={jest.fn()}
        accessibilityLabel="Vista"
        wrap
      />,
    );

    expect(screen.getByLabelText('Vista')).toHaveStyle({ flexWrap: 'wrap' });
    for (const tab of screen.getAllByRole('tab')) {
      expect(tab).toHaveStyle({ flexGrow: 1 });
      expect(tab).not.toHaveStyle({ flex: 1 });
    }
  });

  it('keeps its options on one line by default', async () => {
    await render(
      <GelSegmented
        options={OPTIONS}
        value="map"
        onChange={jest.fn()}
        accessibilityLabel="Vista"
      />,
    );

    expect(screen.getByLabelText('Vista')).not.toHaveStyle({ flexWrap: 'wrap' });
    for (const tab of screen.getAllByRole('tab')) {
      expect(tab).toHaveStyle({ flex: 1 });
    }
  });

  // Keyboard focus (WCAG 2.4.7, TG-80 review): the ring of the theme on the option the keyboard
  // is on, and only on that one; the selected one already has the shadow of the gel.
  describe('focus ring', () => {
    const ring = expect.stringContaining(focusRingShadow(colors.dia.focusRing));
    const shadowOf = (name: string, role: 'tab' | 'radio') =>
      StyleSheet.flatten(screen.getByRole(role, { name }).props.style as StyleProp<ViewStyle>)
        ?.boxShadow;

    it.each([
      ['tabs', 'tab'],
      ['choice', 'radio'],
    ] as const)(
      'shows the focus ring on the option the keyboard is on, and only on it (kind %s)',
      async (kind, role) => {
        await render(
          <GelSegmented
            options={OPTIONS}
            value="map"
            onChange={jest.fn()}
            accessibilityLabel="Vista"
            kind={kind}
          />,
        );
        expect(shadowOf('Llista', role)).not.toEqual(ring);

        await fireEvent(screen.getByRole(role, { name: 'Llista' }), 'focus');
        expect(shadowOf('Llista', role)).toEqual(ring);
        expect(shadowOf('Mapa', role)).not.toEqual(ring);

        await fireEvent(screen.getByRole(role, { name: 'Llista' }), 'blur');
        expect(shadowOf('Llista', role)).not.toEqual(ring);
      },
    );

    it('shows the focus ring also on the selected option', async () => {
      await render(
        <GelSegmented
          options={OPTIONS}
          value="map"
          onChange={jest.fn()}
          accessibilityLabel="Vista"
        />,
      );

      await fireEvent(screen.getByRole('tab', { name: 'Mapa' }), 'focus');

      expect(shadowOf('Mapa', 'tab')).toEqual(ring);
    });
  });
});

// Regression (TG-968): a label that wraps stuck to the left of its button.
describe('GelSegmented: wrapped label (TG-968)', () => {
  it('centres its label', async () => {
    await render(
      <GelSegmented
        options={OPTIONS}
        value="map"
        onChange={jest.fn()}
        accessibilityLabel="Vista"
      />,
    );

    expect(StyleSheet.flatten(screen.getByText('Mapa').props.style).textAlign).toBe('center');
    expect(StyleSheet.flatten(screen.getByText('Llista').props.style).textAlign).toBe('center');
  });
});
