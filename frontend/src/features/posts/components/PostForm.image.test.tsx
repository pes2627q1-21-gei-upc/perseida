import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { AppError } from '../../../shared/errors';
import type { PostImage } from '../api/posts';
import { pickPostImage } from '../postImage';
import { PostForm } from './PostForm';

jest.mock('../postImage', () => ({
  ...jest.requireActual('../postImage'),
  pickPostImage: jest.fn(),
}));

const pick = jest.mocked(pickPostImage);
const PHOTO: PostImage = { uri: 'file:///saturn.jpg', name: 'saturn.jpg', type: 'image/jpeg' };
const ADD = 'Afegeix una foto';
const REMOVE = 'Treu la foto';
const PREVIEW = 'Foto que s’afegirà a la publicació';

async function typeText(text: string) {
  await fireEvent.changeText(screen.getByLabelText('La teva publicació'), text);
}

async function addPhoto() {
  await fireEvent.press(screen.getByRole('button', { name: ADD }));
  await screen.findByLabelText(PREVIEW);
}

beforeEach(() => {
  pick.mockReset();
  pick.mockResolvedValue({ kind: 'picked', image: PHOTO });
});

describe('PostForm, a photo with the post (TG-96)', () => {
  it('TG-96 shows the photo picked from the gallery before publishing', async () => {
    await render(<PostForm mode="create" onSubmit={jest.fn()} />);

    await addPhoto();

    expect(screen.getByLabelText(PREVIEW).props.source).toEqual({ uri: PHOTO.uri });
    expect(screen.queryByRole('button', { name: ADD })).toBeNull();
  });

  it('TG-96 publishes the text with the photo, and empties both after publishing', async () => {
    const onSubmit = jest.fn().mockResolvedValue(undefined);
    await render(<PostForm mode="create" onSubmit={onSubmit} />);
    await typeText('Saturn');
    await addPhoto();

    await fireEvent.press(screen.getByRole('button', { name: 'Publica' }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith('Saturn', PHOTO));
    await waitFor(() => expect(screen.queryByLabelText(PREVIEW)).toBeNull());
    expect(screen.getByRole('button', { name: ADD })).toBeOnTheScreen();
  });

  it('TG-96 a post without photo is published with the text only', async () => {
    const onSubmit = jest.fn().mockResolvedValue(undefined);
    await render(<PostForm mode="create" onSubmit={onSubmit} />);
    await typeText('Saturn');

    await fireEvent.press(screen.getByRole('button', { name: 'Publica' }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith('Saturn'));
  });

  it('TG-96 the photo can be removed before publishing', async () => {
    const onSubmit = jest.fn().mockResolvedValue(undefined);
    await render(<PostForm mode="create" onSubmit={onSubmit} />);
    await typeText('Saturn');
    await addPhoto();

    await fireEvent.press(screen.getByRole('button', { name: REMOVE }));
    await fireEvent.press(screen.getByRole('button', { name: 'Publica' }));

    expect(screen.queryByLabelText(PREVIEW)).toBeNull();
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith('Saturn'));
  });

  it('TG-96 closing the gallery leaves the form as it was', async () => {
    pick.mockResolvedValue({ kind: 'canceled' });
    await render(<PostForm mode="create" onSubmit={jest.fn()} />);

    await fireEvent.press(screen.getByRole('button', { name: ADD }));

    await waitFor(() => expect(pick).toHaveBeenCalled());
    expect(screen.queryByLabelText(PREVIEW)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('TG-96 says a photo over 5 MB is too large, and does not add it', async () => {
    pick.mockResolvedValue({ kind: 'tooLarge' });
    await render(<PostForm mode="create" onSubmit={jest.fn()} />);

    await fireEvent.press(screen.getByRole('button', { name: ADD }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'La imatge pot ocupar com a màxim 5 MB.',
    );
    expect(screen.queryByLabelText(PREVIEW)).toBeNull();
  });

  it('TG-96 keeps the text and the photo when the server refuses the image', async () => {
    const onSubmit = jest
      .fn()
      .mockRejectedValue(
        new AppError({ kind: 'http', code: 'INVALID_IMAGE', status: 422, retryable: false }),
      );
    await render(<PostForm mode="create" onSubmit={onSubmit} />);
    await typeText('Saturn');
    await addPhoto();

    await fireEvent.press(screen.getByRole('button', { name: 'Publica' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'La imatge no és vàlida. Tria una foto JPEG, PNG o WebP.',
    );
    expect(screen.getByLabelText(PREVIEW)).toBeOnTheScreen();
  });

  it('TG-96 editing a post offers no photo: only its text changes', async () => {
    await render(<PostForm mode="edit" initialText="Saturn" onSubmit={jest.fn()} />);

    expect(screen.queryByRole('button', { name: ADD })).toBeNull();
  });
});

describe('PostForm, photo button and children with a photo (TG-943)', () => {
  it('TG-943 the photo button is a button of its own and disappears once a photo is chosen', async () => {
    await render(<PostForm mode="create" onSubmit={jest.fn()} />);
    expect(screen.getByRole('button', { name: ADD })).toBeOnTheScreen();

    await addPhoto();

    expect(screen.queryByRole('button', { name: ADD })).toBeNull();
    expect(screen.getByRole('button', { name: REMOVE })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Publica' })).toBeOnTheScreen();
  });

  it('TG-943 edit mode never offers a photo', async () => {
    await render(<PostForm mode="edit" initialText="Hola" onSubmit={jest.fn()} />);

    expect(screen.queryByRole('button', { name: ADD })).toBeNull();
    expect(pick).not.toHaveBeenCalled();
  });
});
