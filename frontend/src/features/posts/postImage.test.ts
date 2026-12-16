import * as ImagePicker from 'expo-image-picker';

import { mediaUrl, pickPostImage, POST_IMAGE_MAX_BYTES } from './postImage';

jest.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: jest.fn(),
}));

const launch = jest.mocked(ImagePicker.launchImageLibraryAsync);

function picked(asset: Partial<ImagePicker.ImagePickerAsset>) {
  return {
    canceled: false,
    assets: [{ uri: 'file:///photo.jpg', width: 800, height: 600, ...asset }],
  } as ImagePicker.ImagePickerResult;
}

describe('mediaUrl (TG-96)', () => {
  it('TG-96 puts the path of an image on the origin of the API', () => {
    expect(mediaUrl('/media/posts/a.jpg')).toBe('http://api.test/media/posts/a.jpg');
  });

  it.each([null, '', 'https://elsewhere.test/a.jpg', '/api/users/me', '//evil.test/media/a.jpg'])(
    'TG-96 never loads an image that is not under /media/ of the API (%s)',
    (path) => {
      expect(mediaUrl(path)).toBeUndefined();
    },
  );
});

describe('pickPostImage (TG-96)', () => {
  beforeEach(() => launch.mockReset());

  it('TG-96 opens the gallery for images only, without editing', async () => {
    launch.mockResolvedValue({ canceled: true, assets: null });

    await pickPostImage();

    expect(launch).toHaveBeenCalledWith(
      expect.objectContaining({ mediaTypes: ['images'], allowsEditing: false }),
    );
  });

  it('TG-96 gives nothing when the person closes the gallery', async () => {
    launch.mockResolvedValue({ canceled: true, assets: null });

    await expect(pickPostImage()).resolves.toEqual({ kind: 'canceled' });
  });

  it('TG-96 gives the photo with its name and type', async () => {
    launch.mockResolvedValue(
      picked({ fileName: 'saturn.png', mimeType: 'image/png', fileSize: 1000 }),
    );

    await expect(pickPostImage()).resolves.toEqual({
      kind: 'picked',
      image: { uri: 'file:///photo.jpg', name: 'saturn.png', type: 'image/png' },
    });
  });

  it('TG-96 names a photo without name or type as a JPEG', async () => {
    launch.mockResolvedValue(picked({ fileName: null, mimeType: undefined }));

    await expect(pickPostImage()).resolves.toEqual({
      kind: 'picked',
      image: { uri: 'file:///photo.jpg', name: 'photo.jpg', type: 'image/jpeg' },
    });
  });

  it('TG-96 keeps the File the web picker gives, to upload it as it is', async () => {
    const file = new Blob(['jpeg'], { type: 'image/jpeg' }) as File;
    launch.mockResolvedValue(picked({ file, mimeType: 'image/jpeg', fileName: 'a.jpg' }));

    const result = await pickPostImage();

    expect(result).toMatchObject({ kind: 'picked', image: { file } });
  });

  it('TG-96 refuses a photo over 5 MB before uploading it', async () => {
    launch.mockResolvedValue(picked({ fileSize: POST_IMAGE_MAX_BYTES + 1 }));

    await expect(pickPostImage()).resolves.toEqual({ kind: 'tooLarge' });
  });

  it('TG-96 accepts a photo of exactly 5 MB', async () => {
    launch.mockResolvedValue(picked({ fileSize: POST_IMAGE_MAX_BYTES }));

    await expect(pickPostImage()).resolves.toMatchObject({ kind: 'picked' });
  });
});
