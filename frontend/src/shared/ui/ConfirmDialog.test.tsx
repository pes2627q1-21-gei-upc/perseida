import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet, Text, useWindowDimensions } from 'react-native';

import { colors } from '../theme';
import { ConfirmDialog } from './ConfirmDialog';

async function renderDialog(overrides: Partial<React.ComponentProps<typeof ConfirmDialog>> = {}) {
  const onConfirm = jest.fn();
  const onCancel = jest.fn();
  await render(
    <ConfirmDialog
      visible
      title="Vols esborrar aquesta sortida?"
      message="No es pot desfer."
      confirmLabel="Esborra"
      cancelLabel="Cancel·la"
      onConfirm={onConfirm}
      onCancel={onCancel}
      {...overrides}
    />,
  );
  return { onConfirm, onCancel };
}

describe('ConfirmDialog', () => {
  it('shows nothing while it is not visible', async () => {
    await renderDialog({ visible: false });

    expect(screen.queryByText('Vols esborrar aquesta sortida?')).toBeNull();
  });

  it('shows the question as a header, the message and both buttons', async () => {
    await renderDialog();

    expect(
      screen.getByRole('header', { name: 'Vols esborrar aquesta sortida?' }),
    ).toBeOnTheScreen();
    expect(screen.getByText('No es pot desfer.')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Esborra' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Cancel·la' })).toBeOnTheScreen();
  });

  it('is announced as a modal, so the screen behind is left alone', async () => {
    await renderDialog();

    expect(screen.getByTestId('confirm-dialog').props.accessibilityViewIsModal).toBe(true);
  });

  it('darkens the screen behind it with the scrim of the theme', async () => {
    await renderDialog();

    // Jest's colour scheme is light, so the theme is `dia`.
    expect(screen.getByTestId('confirm-dialog')).toHaveStyle({
      backgroundColor: colors.dia.surface.scrim,
    });
  });

  it('confirms with the confirm button and does not cancel', async () => {
    const { onConfirm, onCancel } = await renderDialog();

    await fireEvent.press(screen.getByRole('button', { name: 'Esborra' }));

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('cancels with the cancel button and does not confirm', async () => {
    const { onConfirm, onCancel } = await renderDialog();

    await fireEvent.press(screen.getByRole('button', { name: 'Cancel·la' }));

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('cancels with the back button of the system or Escape on the web', async () => {
    const { onConfirm, onCancel } = await renderDialog();

    fireEvent(screen.getByTestId('confirm-dialog-modal'), 'requestClose');

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('is busy while the action runs and ignores new taps', async () => {
    const { onConfirm } = await renderDialog({ busy: true });

    const confirm = screen.getByRole('button', { name: 'Esborra' });
    expect(confirm.props.accessibilityState.busy).toBe(true);
    await fireEvent.press(confirm);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('is not busy by default', async () => {
    await renderDialog();

    expect(screen.getByRole('button', { name: 'Esborra' }).props.accessibilityState.busy).toBe(
      false,
    );
  });

  it('shows what the screen puts inside it (a form), between the message and the buttons (TG-80)', async () => {
    await renderDialog({ children: <Text>Motius de la denúncia</Text> });

    expect(screen.getByText('Motius de la denúncia')).toBeOnTheScreen();
  });

  it('shows no extra content by default', async () => {
    await renderDialog();

    expect(screen.queryByText('Motius de la denúncia')).toBeNull();
  });

  it('cannot be confirmed while confirmDisabled is set, and says so (TG-80)', async () => {
    const { onConfirm } = await renderDialog({ confirmDisabled: true });

    const confirm = screen.getByRole('button', { name: 'Esborra' });
    expect(confirm.props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(confirm);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('can be confirmed by default', async () => {
    await renderDialog();

    expect(screen.getByRole('button', { name: 'Esborra' }).props.accessibilityState.disabled).toBe(
      false,
    );
  });
});

describe('ConfirmDialog, long content (TG-80, text size and keyboard)', () => {
  /** Reads the height of the window the same way the dialog does. */
  function WindowHeight({ onHeight }: { onHeight: (height: number) => void }) {
    onHeight(useWindowDimensions().height);
    return null;
  }

  it('scrolls what the screen puts inside it, with a height limited by the window', async () => {
    let windowHeight = 0;
    await renderDialog({
      children: (
        <>
          <Text>Motius de la denúncia</Text>
          <WindowHeight onHeight={(height) => (windowHeight = height)} />
        </>
      ),
    });

    const scroll = screen.getByTestId('confirm-dialog-content');
    expect(within(scroll).getByText('Motius de la denúncia')).toBeOnTheScreen();
    const { maxHeight } = StyleSheet.flatten(scroll.props.style);
    expect(typeof maxHeight).toBe('number');
    expect(maxHeight as number).toBeGreaterThan(0);
    expect(maxHeight as number).toBeLessThan(windowHeight);
  });

  // `confirm-dialog-keyboard` is the KeyboardAvoidingView of the dialog. Its host view does not
  // keep `behavior`, and Jest has no layout to measure: how far it moves is checked on a device.
  it('keeps the panel, its field and its buttons inside the view that avoids the keyboard (WCAG 2.4.11)', async () => {
    await renderDialog({ children: <Text>Motius de la denúncia</Text> });

    const avoiding = screen.getByTestId('confirm-dialog-keyboard');
    expect(within(avoiding).getByTestId('confirm-dialog-content')).toBeOnTheScreen();
    expect(within(avoiding).getByRole('button', { name: 'Esborra' })).toBeOnTheScreen();
    expect(within(avoiding).getByRole('button', { name: 'Cancel·la' })).toBeOnTheScreen();
  });

  it('keeps both buttons outside the scrollable part, so they are never covered', async () => {
    await renderDialog({ children: <Text>Motius de la denúncia</Text> });

    const scroll = screen.getByTestId('confirm-dialog-content');
    expect(within(scroll).queryByRole('button', { name: 'Esborra' })).toBeNull();
    expect(within(scroll).queryByRole('button', { name: 'Cancel·la' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Esborra' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Cancel·la' })).toBeOnTheScreen();
  });
});
