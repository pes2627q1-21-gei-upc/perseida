import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';

import { achievement } from '../../../../__mocks__/achievements';
import { AppError } from '../../../shared/errors';
import i18n from '../../../shared/i18n';
import { recordAchievementShare } from '../api/recordAchievementShare';
import { achievementKeys } from '../hooks/useMyAchievements';
import { shareAchievement } from '../share/shareAchievement';
import { AchievementDialog } from './AchievementDialog';

jest.mock('../share/shareAchievement');
jest.mock('../api/recordAchievementShare');

const shareMock = jest.mocked(shareAchievement);
const recordMock = jest.mocked(recordAchievementShare);
let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const unlocked = achievement({
  code: 'primera_llum',
  current: 1,
  goal: 1,
  unlocked: true,
  unlocked_at: '2026-11-10T08:00:00Z',
});
const other = achievement({
  code: 'orbita_setmanal',
  name: 'Òrbita setmanal',
  description: 'Set dies seguits.',
  unlocked: true,
});

async function renderDialog(shown: typeof unlocked | null = unlocked) {
  const onClose = jest.fn();
  const view = await render(<AchievementDialog achievement={shown} onClose={onClose} />, {
    wrapper,
  });
  return { onClose, ...view };
}

beforeEach(() => {
  client = new QueryClient();
  shareMock.mockResolvedValue(undefined);
  recordMock.mockResolvedValue(undefined);
});

afterEach(async () => {
  shareMock.mockReset();
  await act(async () => {
    await i18n.changeLanguage('ca');
  });
});

describe('AchievementDialog (TG-59 #578)', () => {
  it('shows the title and the description of the achievement', async () => {
    await renderDialog();

    expect(screen.getByRole('header', { name: 'Primera llum' })).toBeOnTheScreen();
    expect(
      screen.getByText("Entra a l'app un dia i obre la imatge astronòmica del dia."),
    ).toBeOnTheScreen();
  });

  it('criterion 7: the description is translated by code when the app has the text', async () => {
    i18n.addResource(
      'es',
      'translation',
      'achievements.descriptions.primera_llum',
      'Entra un día.',
    );
    await act(async () => {
      await i18n.changeLanguage('es');
    });

    await renderDialog();

    expect(screen.getByText('Entra un día.')).toBeOnTheScreen();
    i18n.removeResourceBundle('es', 'translation');
  });

  it('criterion 7: the window follows the language of the app, with the text of the app', async () => {
    const { rerender, onClose } = await renderDialog(other);
    await act(async () => {
      await i18n.changeLanguage('en');
    });
    await rerender(<AchievementDialog achievement={other} onClose={onClose} />);

    expect(screen.getByRole('header', { name: 'Weekly orbit' })).toBeOnTheScreen();
    expect(screen.getByText('Keep your streak going for 7 days in a row.')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Share' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Close' })).toBeOnTheScreen();
  });

  it('an achievement the app does not know yet shows the description the server sends', async () => {
    await renderDialog(
      achievement({
        code: 'nova_fita',
        name: 'Nova fita',
        description: 'Una fita nova.',
        unlocked: true,
      }),
    );

    expect(screen.getByRole('header', { name: 'Nova fita' })).toBeOnTheScreen();
    expect(screen.getByText('Una fita nova.')).toBeOnTheScreen();
  });

  it('the share button is busy while the menu is open and free again afterwards', async () => {
    let finish!: () => void;
    shareMock.mockImplementation(
      () => new Promise<undefined>((resolve) => (finish = () => resolve(undefined))),
    );
    await renderDialog();
    const busy = (value: boolean) =>
      expect(screen.getByRole('button', { name: 'Compartir' })).toHaveProp(
        'accessibilityState',
        expect.objectContaining({ busy: value }),
      );
    busy(false);

    await fireEvent.press(screen.getByRole('button', { name: 'Compartir' }));
    busy(true);
    await act(async () => finish());

    await waitFor(() => busy(false));
  });

  it('the share button is free again after a failure, so it can be tried once more', async () => {
    shareMock.mockRejectedValue(
      new AppError({ kind: 'http', code: 'SHARE_FAILED', status: 0, retryable: true }),
    );
    await renderDialog();

    await fireEvent.press(screen.getByRole('button', { name: 'Compartir' }));

    await screen.findByRole('alert');
    expect(screen.getByRole('button', { name: 'Compartir' })).toHaveProp(
      'accessibilityState',
      expect.objectContaining({ busy: false }),
    );
  });

  describe('the share error is announced once, whatever the platform (WCAG 4.1.3)', () => {
    afterEach(() => {
      jest.restoreAllMocks();
    });

    const failShare = async () => {
      shareMock.mockRejectedValue(
        new AppError({ kind: 'http', code: 'SHARE_FAILED', status: 0, retryable: true }),
      );
      await renderDialog();
      await fireEvent.press(screen.getByRole('button', { name: 'Compartir' }));
      return screen.findByRole('alert');
    };

    it('on Android the alert is a polite live region and nothing is announced by hand', async () => {
      jest.replaceProperty(Platform, 'OS', 'android');
      const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockClear();

      expect(await failShare()).toHaveProp('accessibilityLiveRegion', 'polite');
      expect(announce).not.toHaveBeenCalled();
    });

    it('on iOS it is announced by hand, since the live region is not enough', async () => {
      jest.replaceProperty(Platform, 'OS', 'ios');
      const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockClear();

      await failShare();

      expect(announce).toHaveBeenCalledWith(
        "No s'ha pogut obrir el menú de compartir. Torna-ho a provar.",
      );
    });

    it('on the web the role alert is enough: no second live region, no announcement', async () => {
      jest.replaceProperty(Platform, 'OS', 'web');
      const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockClear();

      expect(await failShare()).not.toHaveProp('accessibilityLiveRegion');
      expect(announce).not.toHaveBeenCalled();
    });
  });

  it('the window is closed while there is no achievement', async () => {
    await renderDialog(null);

    expect(screen.queryByTestId('achievement-dialog-modal')).not.toBeOnTheScreen();
  });

  it('shows nothing without an achievement', async () => {
    await renderDialog(null);

    expect(screen.queryByRole('header')).not.toBeOnTheScreen();
    expect(screen.queryByText('Tancar')).not.toBeOnTheScreen();
  });

  it('criterion 5: «Compartir» shares the achievement with its translated name', async () => {
    await renderDialog();

    await fireEvent.press(screen.getByRole('button', { name: 'Compartir' }));

    expect(shareMock).toHaveBeenCalledTimes(1);
    // The third argument tells the server once it is shared (TG-862).
    expect(shareMock).toHaveBeenCalledWith(
      'Primera llum',
      expect.any(Function),
      expect.any(Function),
    );
  });

  it('TG-862 once shared, the fita is recorded and the achievements on screen are refreshed', async () => {
    shareMock.mockImplementation(async (_name, _t, record) => {
      await record?.();
      return undefined;
    });
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    await renderDialog();

    await fireEvent.press(screen.getByRole('button', { name: 'Compartir' }));

    await waitFor(() =>
      expect(invalidate).toHaveBeenCalledWith({ queryKey: achievementKeys.mine() }),
    );
    expect(recordMock).toHaveBeenCalledWith('primera_llum');
    expect(recordMock.mock.invocationCallOrder[0]).toBeLessThan(
      invalidate.mock.invocationCallOrder[0],
    );
  });

  it('criterion 8: the share button says which achievement it shares', async () => {
    await renderDialog();

    expect(screen.getByRole('button', { name: 'Compartir' })).toHaveProp(
      'accessibilityHint',
      'Comparteix la fita "Primera llum"',
    );
  });

  it('criterion 6: closing the share menu without sending shows no error', async () => {
    shareMock.mockResolvedValue(undefined);
    await renderDialog();

    await fireEvent.press(screen.getByRole('button', { name: 'Compartir' }));

    expect(screen.queryByRole('alert')).not.toBeOnTheScreen();
  });

  it('TG-930 when the text was only copied (web without share menu) it says so, not as an error', async () => {
    shareMock.mockResolvedValue('copied');
    await renderDialog();

    await fireEvent.press(screen.getByRole('button', { name: 'Compartir' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Text copiat al porta-retalls.');
    expect(screen.queryByRole('alert')).not.toBeOnTheScreen();
  });

  it('a real failure of the share menu is explained inside the dialog', async () => {
    shareMock.mockRejectedValue(
      new AppError({ kind: 'http', code: 'SHARE_FAILED', status: 0, retryable: true }),
    );
    await renderDialog();

    await fireEvent.press(screen.getByRole('button', { name: 'Compartir' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "No s'ha pogut obrir el menú de compartir. Torna-ho a provar.",
    );
  });

  it('the error of an achievement does not follow the next one that is opened', async () => {
    shareMock.mockRejectedValue(
      new AppError({ kind: 'http', code: 'SHARE_FAILED', status: 0, retryable: true }),
    );
    const { rerender, onClose } = await renderDialog();
    await fireEvent.press(screen.getByRole('button', { name: 'Compartir' }));
    await screen.findByRole('alert');

    await rerender(<AchievementDialog achievement={other} onClose={onClose} />);

    expect(screen.queryByRole('alert')).not.toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Òrbita setmanal' })).toBeOnTheScreen();
  });

  it('«Tancar» closes the dialog', async () => {
    const { onClose } = await renderDialog();

    await fireEvent.press(screen.getByRole('button', { name: 'Tancar' }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes with the back button of the system or Escape on the web', async () => {
    const { onClose } = await renderDialog();

    await fireEvent(screen.getByTestId('achievement-dialog-modal'), 'requestClose');

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
