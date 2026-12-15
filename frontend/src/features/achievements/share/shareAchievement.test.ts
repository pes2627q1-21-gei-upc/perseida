import i18n from 'i18next';
import { Share } from 'react-native';

import '../../../shared/i18n';
import { AppError } from '../../../shared/errors';
import { shareAchievement } from './shareAchievement';

afterEach(async () => {
  jest.restoreAllMocks();
  await i18n.changeLanguage('ca');
});

describe('shareAchievement (TG-59 #579)', () => {
  it('TG-862 on the web the share resolves without a result: it is shared and it counts', async () => {
    // react-native-web returns navigator.share(), which resolves undefined.
    jest
      .spyOn(Share, 'share')
      .mockResolvedValue(undefined as unknown as Awaited<ReturnType<typeof Share.share>>);
    const record = jest.fn(async () => undefined);

    await expect(shareAchievement('Lluna plena', i18n.t, record)).resolves.toBeUndefined();

    expect(record).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['ca', 'He desbloquejat "7 dies de ratxa" a Perseida!'],
    ['es', '¡He desbloqueado "7 dies de ratxa" en Perseida!'],
    ['en', 'I unlocked "7 dies de ratxa" on Perseida!'],
  ])('opens the share menu with the text in %s', async (language, message) => {
    await i18n.changeLanguage(language);
    const share = jest
      .spyOn(Share, 'share')
      .mockResolvedValue({ action: Share.sharedAction, activityType: undefined });

    await shareAchievement('7 dies de ratxa', i18n.t);

    expect(share).toHaveBeenCalledTimes(1);
    expect(share).toHaveBeenCalledWith({ message });
  });

  it('does nothing else once the content is shared', async () => {
    jest
      .spyOn(Share, 'share')
      .mockResolvedValue({ action: Share.sharedAction, activityType: undefined });

    await expect(shareAchievement('Lluna plena', i18n.t)).resolves.toBeUndefined();
  });

  it('is not an error when the user closes the menu without sending (iOS and Android)', async () => {
    jest
      .spyOn(Share, 'share')
      .mockResolvedValue({ action: Share.dismissedAction, activityType: undefined });

    await expect(shareAchievement('Lluna plena', i18n.t)).resolves.toBeUndefined();
  });

  it('is not an error when the user cancels the share of the browser (AbortError)', async () => {
    const abort = Object.assign(new Error('Share canceled'), { name: 'AbortError' });
    jest.spyOn(Share, 'share').mockRejectedValue(abort);

    await expect(shareAchievement('Lluna plena', i18n.t)).resolves.toBeUndefined();
  });

  it('turns a real failure of the share API into an AppError with a stable code', async () => {
    jest
      .spyOn(Share, 'share')
      .mockRejectedValue(new Error('Share is not supported in this browser'));

    const failure = await shareAchievement('Lluna plena', i18n.t).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({
      kind: 'http',
      code: 'SHARE_FAILED',
      status: 0,
      retryable: true,
    });
    // The text of the system error is technical: it never reaches the user.
    expect((failure as AppError).message).toBe('SHARE_FAILED');
  });

  it('TG-862 tells the server once the fita is shared, so it counts for the sharing fites', async () => {
    jest
      .spyOn(Share, 'share')
      .mockResolvedValue({ action: Share.sharedAction, activityType: undefined });
    const record = jest.fn(async () => undefined);

    await shareAchievement('Lluna plena', i18n.t, record);

    expect(record).toHaveBeenCalledTimes(1);
  });

  it('TG-862 tells nothing when the menu is closed without sending', async () => {
    jest
      .spyOn(Share, 'share')
      .mockResolvedValue({ action: Share.dismissedAction, activityType: undefined });
    const record = jest.fn(async () => undefined);

    await shareAchievement('Lluna plena', i18n.t, record);

    expect(record).not.toHaveBeenCalled();
  });

  it('TG-862 a failure telling the server is not a failure to share', async () => {
    jest
      .spyOn(Share, 'share')
      .mockResolvedValue({ action: Share.sharedAction, activityType: undefined });

    await expect(
      shareAchievement('Lluna plena', i18n.t, async () => {
        throw new Error('offline');
      }),
    ).resolves.toBeUndefined();
  });
  describe('TG-930 the browser without a share menu (navigator.share)', () => {
    const notSupported = () =>
      jest
        .spyOn(Share, 'share')
        .mockRejectedValue(new Error('Share is not supported in this browser'));
    const withClipboard = (writeText: jest.Mock) =>
      Object.defineProperty(globalThis.navigator, 'clipboard', {
        value: { writeText },
        configurable: true,
      });
    afterEach(() => {
      Reflect.deleteProperty(globalThis.navigator, 'clipboard');
    });

    it('copies the text to the clipboard and says it was copied', async () => {
      notSupported();
      const writeText = jest.fn(async () => undefined);
      withClipboard(writeText);

      await expect(shareAchievement('Lluna plena', i18n.t)).resolves.toBe('copied');

      expect(writeText).toHaveBeenCalledWith('He desbloquejat "Lluna plena" a Perseida!');
    });

    it('does not count a copy as a share', async () => {
      notSupported();
      withClipboard(jest.fn(async () => undefined));
      const record = jest.fn(async () => undefined);

      await shareAchievement('Lluna plena', i18n.t, record);

      expect(record).not.toHaveBeenCalled();
    });

    it('is still SHARE_FAILED when there is no clipboard either', async () => {
      notSupported();

      await expect(shareAchievement('Lluna plena', i18n.t)).rejects.toMatchObject({
        code: 'SHARE_FAILED',
      });
    });

    it('is SHARE_FAILED when the clipboard refuses the text', async () => {
      notSupported();
      withClipboard(jest.fn(async () => Promise.reject(new Error('denied'))));

      await expect(shareAchievement('Lluna plena', i18n.t)).rejects.toMatchObject({
        code: 'SHARE_FAILED',
      });
    });
  });
});
