/**
 * TG-66 criteri 7 (review de la PR #271): signing in again as the person the offline data belongs
 * to keeps the queue not yet sent; whoever else signs in finds nothing of the person before.
 */
import { wipeOfflineDb } from '../../shared/offline/db';
import { getOfflineOwner, saveOfflineOwner } from '../../shared/offline/offlineOwner';
import { prepareOfflineForSignIn } from './session';

jest.mock('../../shared/offline/db', () => ({
  wipeOfflineDb: jest.fn(async () => undefined),
}));

jest.mock('../../shared/offline/offlineOwner', () => ({
  getOfflineOwner: jest.fn(async () => null),
  saveOfflineOwner: jest.fn(async () => undefined),
  clearOfflineOwner: jest.fn(async () => undefined),
}));

jest.mock('expo-secure-store', () => ({
  setItemAsync: jest.fn(async () => undefined),
  getItemAsync: jest.fn(async () => null),
  deleteItemAsync: jest.fn(async () => undefined),
}));

function tokenOf(claims: Record<string, unknown>): string {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${part({ alg: 'RS256' })}.${part(claims)}.signature`;
}

afterEach(() => {
  jest.clearAllMocks();
});

describe('prepareOfflineForSignIn', () => {
  it('keeps the offline data when the same person signs in again', async () => {
    jest.mocked(getOfflineOwner).mockResolvedValueOnce('sub-1');

    await prepareOfflineForSignIn(tokenOf({ sub: 'sub-1' }));

    expect(wipeOfflineDb).not.toHaveBeenCalled();
    expect(saveOfflineOwner).toHaveBeenCalledWith('sub-1');
  });

  it('wipes the offline data when another person signs in, and remembers the new owner', async () => {
    jest.mocked(getOfflineOwner).mockResolvedValueOnce('sub-1');

    await prepareOfflineForSignIn(tokenOf({ sub: 'sub-2' }));

    expect(wipeOfflineDb).toHaveBeenCalledTimes(1);
    expect(saveOfflineOwner).toHaveBeenCalledWith('sub-2');
    expect(jest.mocked(wipeOfflineDb).mock.invocationCallOrder[0]).toBeLessThan(
      jest.mocked(saveOfflineOwner).mock.invocationCallOrder[0]!,
    );
  });

  it('wipes when nobody is remembered as the owner', async () => {
    await prepareOfflineForSignIn(tokenOf({ sub: 'sub-1' }));

    expect(wipeOfflineDb).toHaveBeenCalledTimes(1);
  });

  it('wipes when the owner cannot be read', async () => {
    jest.mocked(getOfflineOwner).mockRejectedValueOnce(new Error('keychain locked'));

    await prepareOfflineForSignIn(tokenOf({ sub: 'sub-1' }));

    expect(wipeOfflineDb).toHaveBeenCalledTimes(1);
  });

  it('wipes and remembers no owner when the token says nobody', async () => {
    jest.mocked(getOfflineOwner).mockResolvedValueOnce('sub-1');

    await prepareOfflineForSignIn('not-a-jwt');

    expect(wipeOfflineDb).toHaveBeenCalledTimes(1);
    expect(saveOfflineOwner).not.toHaveBeenCalled();
  });

  it('does not fail the sign-in when remembering the owner fails', async () => {
    jest.mocked(saveOfflineOwner).mockRejectedValueOnce(new Error('keychain locked'));
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

    await expect(prepareOfflineForSignIn(tokenOf({ sub: 'sub-1' }))).resolves.toBeUndefined();

    expect(warn).toHaveBeenCalledWith('[offline] OFFLINE_OWNER_SAVE_FAILED', 'keychain locked');
    warn.mockRestore();
  });

  it('never blocks the sign-in on a wipe that does not finish, and leaves a trace', async () => {
    jest.useFakeTimers();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      jest.mocked(wipeOfflineDb).mockReturnValueOnce(new Promise<void>(() => undefined));

      const done = prepareOfflineForSignIn(tokenOf({ sub: 'sub-1' }));
      await jest.advanceTimersByTimeAsync(10_000);
      await expect(done).resolves.toBeUndefined();

      expect(warn).toHaveBeenCalledWith('[offline] OFFLINE_WIPE_TIMEOUT', expect.any(String));
    } finally {
      warn.mockRestore();
      jest.useRealTimers();
    }
  });

  it('does not fail the sign-in when the wipe fails, and leaves a trace', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    jest.mocked(wipeOfflineDb).mockRejectedValueOnce(new Error('sqlite unavailable'));

    await expect(prepareOfflineForSignIn(tokenOf({ sub: 'sub-1' }))).resolves.toBeUndefined();

    expect(warn).toHaveBeenCalledWith('[offline] OFFLINE_WIPE_FAILED', 'sqlite unavailable');
    warn.mockRestore();
  });
});
