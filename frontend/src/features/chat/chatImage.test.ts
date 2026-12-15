import * as ImagePicker from 'expo-image-picker';

import { CHAT_IMAGE_MAX_BYTES, pickChatImage } from './chatImage';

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

describe('pickChatImage (TG-949)', () => {
  beforeEach(() => launch.mockReset());

  it('opens the gallery for images only, without the camera', async () => {
    launch.mockResolvedValue({ canceled: true, assets: null });

    await pickChatImage();

    expect(launch).toHaveBeenCalledWith(
      expect.objectContaining({ mediaTypes: ['images'], allowsEditing: false }),
    );
  });

  it('says nothing was picked when the gallery is closed', async () => {
    launch.mockResolvedValue({ canceled: true, assets: null });

    await expect(pickChatImage()).resolves.toEqual({ kind: 'canceled' });
  });

  it.each(['image/jpeg', 'image/png', 'image/webp'])('accepts %s', async (mimeType) => {
    launch.mockResolvedValue(picked({ mimeType, fileName: 'lluna.img', fileSize: 1000 }));

    await expect(pickChatImage()).resolves.toEqual({
      kind: 'picked',
      image: { uri: 'file:///photo.jpg', name: 'lluna.img', type: mimeType },
    });
  });

  it('names the photo and types it as a JPEG when the picker says neither', async () => {
    launch.mockResolvedValue(picked({}));

    await expect(pickChatImage()).resolves.toEqual({
      kind: 'picked',
      image: { uri: 'file:///photo.jpg', name: 'photo.jpg', type: 'image/jpeg' },
    });
  });

  it.each(['image/gif', 'image/heic', 'image/svg+xml', 'video/mp4'])(
    'refuses %s: only JPEG, PNG and WebP',
    async (mimeType) => {
      launch.mockResolvedValue(picked({ mimeType }));

      await expect(pickChatImage()).resolves.toEqual({ kind: 'unsupported' });
    },
  );

  it('accepts exactly 5 MB and refuses a byte more', async () => {
    launch.mockResolvedValue(picked({ fileSize: CHAT_IMAGE_MAX_BYTES }));
    await expect(pickChatImage()).resolves.toMatchObject({ kind: 'picked' });

    launch.mockResolvedValue(picked({ fileSize: CHAT_IMAGE_MAX_BYTES + 1 }));
    await expect(pickChatImage()).resolves.toEqual({ kind: 'tooLarge' });
  });
});
