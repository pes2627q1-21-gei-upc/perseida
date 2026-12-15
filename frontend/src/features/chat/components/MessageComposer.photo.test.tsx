import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { pickChatImage } from '../chatImage';
import { MessageComposer } from './MessageComposer';

jest.mock('../chatImage', () => ({
  ...jest.requireActual('../chatImage'),
  pickChatImage: jest.fn(),
}));

const IMAGE = { uri: 'file:///lluna.jpg', name: 'lluna.jpg', type: 'image/jpeg' };

function attach() {
  return screen.getByRole('button', { name: 'Adjunta una foto' });
}
function sendButton() {
  return screen.getByRole('button', { name: 'Envia' });
}
async function pick() {
  jest.mocked(pickChatImage).mockResolvedValue({ kind: 'picked', image: IMAGE });
  await fireEvent.press(attach());
  await screen.findByTestId('chat-photo-preview');
}

beforeEach(() => jest.mocked(pickChatImage).mockReset());

describe('MessageComposer, photos (TG-949)', () => {
  it('has a button to attach a photo, with a name for screen readers (WCAG 4.1.2)', async () => {
    await render(<MessageComposer onSend={jest.fn()} />);

    expect(attach()).toBeOnTheScreen();
  });

  it('shows the photo picked as a preview with its description and a button to remove it', async () => {
    await render(<MessageComposer onSend={jest.fn()} />);

    await pick();

    expect(screen.getByLabelText('Foto per enviar')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Treu la foto' })).toBeOnTheScreen();
  });

  it('removes the photo', async () => {
    await render(<MessageComposer onSend={jest.fn()} />);
    await pick();

    await fireEvent.press(screen.getByRole('button', { name: 'Treu la foto' }));

    expect(screen.queryByTestId('chat-photo-preview')).not.toBeOnTheScreen();
    expect(sendButton().props.accessibilityState.disabled).toBe(true);
  });

  it('can send a photo with no text', async () => {
    const onSend = jest.fn().mockResolvedValue(undefined);
    await render(<MessageComposer onSend={onSend} />);
    await pick();

    expect(sendButton().props.accessibilityState.disabled).toBe(false);
    await fireEvent.press(sendButton());

    await waitFor(() => expect(onSend).toHaveBeenCalledWith('', IMAGE));
    await waitFor(() => expect(screen.queryByTestId('chat-photo-preview')).not.toBeOnTheScreen());
  });

  it('sends the trimmed text with the photo', async () => {
    const onSend = jest.fn().mockResolvedValue(undefined);
    await render(<MessageComposer onSend={onSend} />);
    await pick();
    await fireEvent.changeText(screen.getByLabelText('Escriu un missatge'), '  Mira la Lluna ');

    await fireEvent.press(sendButton());

    await waitFor(() => expect(onSend).toHaveBeenCalledWith('Mira la Lluna', IMAGE));
  });

  it('sends a text without a photo as before, with no second argument', async () => {
    const onSend = jest.fn().mockResolvedValue(undefined);
    await render(<MessageComposer onSend={onSend} />);
    await fireEvent.changeText(screen.getByLabelText('Escriu un missatge'), 'Hola');

    await fireEvent.press(sendButton());

    await waitFor(() => expect(onSend).toHaveBeenCalledWith('Hola', undefined));
  });

  it('keeps nothing when the gallery is closed', async () => {
    jest.mocked(pickChatImage).mockResolvedValue({ kind: 'canceled' });
    await render(<MessageComposer onSend={jest.fn()} />);

    await fireEvent.press(attach());

    expect(screen.queryByTestId('chat-photo-preview')).not.toBeOnTheScreen();
    expect(screen.queryByRole('alert')).not.toBeOnTheScreen();
  });

  it.each([
    ['tooLarge', 'La foto pot ocupar com a màxim 5 MB.'],
    ['unsupported', 'Només es poden enviar fotos JPEG, PNG o WebP.'],
  ] as const)(
    'says why a photo (%s) was refused, in an alert, and keeps none',
    async (kind, message) => {
      jest.mocked(pickChatImage).mockResolvedValue({ kind });
      await render(<MessageComposer onSend={jest.fn()} />);

      await fireEvent.press(attach());

      expect(await screen.findByRole('alert')).toHaveTextContent(message);
      expect(screen.queryByTestId('chat-photo-preview')).not.toBeOnTheScreen();
    },
  );

  it('cannot attach while the composer is busy or disabled', async () => {
    await render(<MessageComposer onSend={jest.fn()} busy />);

    expect(attach().props.accessibilityState.disabled).toBe(true);
  });
});
