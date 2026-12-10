/** TG-62 (PR 4a): the success haptic of a follow is a bonus; if it fails nothing breaks. */
import * as Haptics from 'expo-haptics';

import { hapticSuccess } from './haptics';

jest.mock('expo-haptics', () => ({
  notificationAsync: jest.fn(),
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
}));

beforeEach(() => {
  jest.mocked(Haptics.notificationAsync).mockReset().mockResolvedValue(undefined);
});

describe('hapticSuccess (TG-62)', () => {
  it('asks for the success notification', async () => {
    await hapticSuccess();

    expect(Haptics.notificationAsync).toHaveBeenCalledWith(
      Haptics.NotificationFeedbackType.Success,
    );
  });

  it('does not break when the haptic engine rejects (web, some devices)', async () => {
    jest.mocked(Haptics.notificationAsync).mockRejectedValue(new Error('unavailable'));

    await expect(Promise.resolve(hapticSuccess())).resolves.toBeUndefined();
  });

  it('does not break when the haptic call throws', async () => {
    jest.mocked(Haptics.notificationAsync).mockImplementation(() => {
      throw new Error('missing');
    });

    await expect(Promise.resolve().then(() => hapticSuccess())).resolves.toBeUndefined();
  });
});
