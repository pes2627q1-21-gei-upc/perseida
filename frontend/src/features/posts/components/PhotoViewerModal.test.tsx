import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Platform } from 'react-native';

import ca from '../../../../locales/ca.json';
import en from '../../../../locales/en.json';
import es from '../../../../locales/es.json';
import i18n from '../../../shared/i18n';
import { PhotoViewerModal } from './PhotoViewerModal';

// TG-950 T2: the viewer enlarges one photo of the event strip and says who uploaded it.

const PHOTO = { uri: 'https://example.test/media/posts/b.jpg', author: 'Bru' };
const LABEL = 'Foto de la publicació de Bru';

describe('PhotoViewerModal (TG-950 T2)', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('renders nothing when there is no photo', async () => {
    const { toJSON } = await render(<PhotoViewerModal photo={null} onClose={jest.fn()} />);

    expect(toJSON()).toBeNull();
  });

  it('shows the big photo, contained, with its accessible name', async () => {
    await render(<PhotoViewerModal photo={PHOTO} onClose={jest.fn()} />);

    const image = screen.getByLabelText(LABEL);
    expect(image.props.source).toEqual({ uri: PHOTO.uri });
    expect(image.props.resizeMode).toBe('contain');
  });

  it('shows the name of who uploaded it as visible text', async () => {
    await render(<PhotoViewerModal photo={PHOTO} onClose={jest.fn()} />);

    expect(screen.getByText('Bru')).toBeTruthy();
  });

  it('closes with the close button, which has an accessible name', async () => {
    const onClose = jest.fn();
    await render(<PhotoViewerModal photo={PHOTO} onClose={onClose} />);

    await fireEvent.press(screen.getByRole('button', { name: i18n.t('posts.viewer.close') }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('has its own close text in ca, es and en, not the one of the stories (TG-961)', () => {
    const close = (file: unknown) =>
      (file as { posts?: { viewer?: { close?: string } } }).posts?.viewer?.close;

    expect(close(ca)).toBe('Tanca la foto');
    expect(close(es)).toBe('Cerrar la foto');
    expect(close(en)).toBe('Close photo');
  });

  it('closes with Escape on the web and stops listening on unmount', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    type KeyListener = (event: { key: string }) => void;
    const listeners: { type: string; handler: KeyListener }[] = [];
    const globals = globalThis as unknown as Record<string, unknown>;
    const originalDocument = globals.document;
    globals.document = {
      addEventListener: (type: string, handler: KeyListener) =>
        void listeners.push({ type, handler }),
      removeEventListener: (type: string, handler: KeyListener) => {
        const index = listeners.findIndex((listener) => listener.handler === handler);
        if (index >= 0) listeners.splice(index, 1);
      },
      querySelector: () => null,
    };
    const onClose = jest.fn();
    try {
      const { unmount } = await render(<PhotoViewerModal photo={PHOTO} onClose={onClose} />);

      for (const { handler } of listeners) handler({ key: 'Enter' });
      expect(onClose).not.toHaveBeenCalled();
      for (const { handler } of listeners) handler({ key: 'Escape' });
      expect(onClose).toHaveBeenCalledTimes(1);

      await act(async () => {
        unmount();
      });
      expect(listeners).toHaveLength(0);
    } finally {
      globals.document = originalDocument;
    }
  });
});
