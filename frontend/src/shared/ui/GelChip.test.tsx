import { fireEvent, render, screen } from '@testing-library/react-native';

import { type StyleProp, StyleSheet, type ViewStyle } from 'react-native';

import i18n from '../i18n';
import { colors, focusRingShadow } from '../theme';
import { touch } from '../theme/layout';
import { GelChip } from './GelChip';
import * as ui from './index';

describe('GelChip (TG-51, criterion 9)', () => {
  it('is a checkbox named by its label', async () => {
    await render(<GelChip label="Lluna" selected={false} onPress={jest.fn()} />);

    expect(screen.getByRole('checkbox', { name: 'Lluna' })).toBeTruthy();
    expect(screen.getByText('Lluna')).toBeTruthy();
  });

  it('announces whether it is selected', async () => {
    const { rerender } = await render(
      <GelChip label="Lluna" selected={false} onPress={jest.fn()} />,
    );
    expect(screen.getByRole('checkbox', { name: 'Lluna', checked: false })).toBeTruthy();

    await rerender(<GelChip label="Lluna" selected onPress={jest.fn()} />);

    expect(screen.getByRole('checkbox', { name: 'Lluna', checked: true })).toBeTruthy();
  });

  it('lets the selected chip shrink a long localized label and keeps it accessible', async () => {
    const label = i18n.t('events.category.meteor_shower');
    await render(<GelChip label={label} selected onPress={jest.fn()} />);

    expect(screen.getByRole('checkbox', { name: label, checked: true })).toBeTruthy();
    const labelText = screen.getByText(label);
    expect(StyleSheet.flatten(labelText.props.style)).toMatchObject({ flexShrink: 1 });
  });

  it('reports the press', async () => {
    const onPress = jest.fn();
    await render(<GelChip label="Lluna" selected={false} onPress={onPress} />);

    await fireEvent.press(screen.getByRole('checkbox', { name: 'Lluna' }));

    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('has a touch target of at least touch.min', async () => {
    await render(<GelChip label="Lluna" selected={false} onPress={jest.fn()} />);

    expect(screen.getByRole('checkbox', { name: 'Lluna' })).toHaveStyle({ minHeight: touch.min });
  });

  it('can be found by its test id', async () => {
    await render(
      <GelChip label="Lluna" selected={false} onPress={jest.fn()} testID="chip-lunar" />,
    );

    expect(screen.getByTestId('chip-lunar')).toBeTruthy();
  });

  it('does not report the press when it is disabled, and announces it', async () => {
    const onPress = jest.fn();
    await render(<GelChip label="Lluna" selected={false} onPress={onPress} disabled />);
    const chip = screen.getByRole('checkbox', { name: 'Lluna' });

    await fireEvent.press(chip);

    expect(onPress).not.toHaveBeenCalled();
    expect(chip.props.accessibilityState.disabled).toBe(true);
  });

  it('is not disabled by default', async () => {
    await render(<GelChip label="Lluna" selected={false} onPress={jest.fn()} />);

    expect(screen.getByRole('checkbox', { name: 'Lluna' }).props.accessibilityState.disabled).toBe(
      false,
    );
  });

  // Single choice (TG-80 review): the chip is one radio of a radiogroup, with the same state.
  it('is a radio named by its label when the choice is single, and announces whether it is chosen', async () => {
    const { rerender } = await render(
      <GelChip label="Lluna" selected={false} onPress={jest.fn()} role="radio" />,
    );
    expect(screen.getByRole('radio', { name: 'Lluna', checked: false })).toBeTruthy();
    expect(screen.queryByRole('checkbox')).toBeNull();

    await rerender(<GelChip label="Lluna" selected onPress={jest.fn()} role="radio" />);

    expect(screen.getByRole('radio', { name: 'Lluna', checked: true })).toBeTruthy();
  });

  it('is exported by the shared UI kit', () => {
    expect(ui.GelChip).toBe(GelChip);
  });

  // Keyboard focus (WCAG 2.4.7, TG-80 review): the ring of the theme, also on a chosen chip,
  // which already has the shadow of the gel.
  describe('focus ring', () => {
    const ring = expect.stringContaining(focusRingShadow(colors.dia.focusRing));
    const shadow = () =>
      StyleSheet.flatten(
        screen.getByRole('checkbox', { name: 'Lluna' }).props.style as StyleProp<ViewStyle>,
      )?.boxShadow;

    it.each([false, true])(
      'shows the focus ring when the keyboard reaches it, and drops it on leaving (selected: %s)',
      async (selected) => {
        await render(<GelChip label="Lluna" selected={selected} onPress={jest.fn()} />);
        const chip = screen.getByRole('checkbox', { name: 'Lluna' });
        expect(shadow()).not.toEqual(ring);

        await fireEvent(chip, 'focus');
        expect(shadow()).toEqual(ring);

        await fireEvent(chip, 'blur');
        expect(shadow()).not.toEqual(ring);
      },
    );
  });
});

// Regression (TG-968): a label that wraps stuck to the left of its button.
describe('GelChip: wrapped label (TG-968)', () => {
  it('centres its label', async () => {
    await render(<GelChip label="Lluvia de estrellas" selected={false} onPress={jest.fn()} />);

    expect(StyleSheet.flatten(screen.getByText('Lluvia de estrellas').props.style).textAlign).toBe(
      'center',
    );
  });
});
