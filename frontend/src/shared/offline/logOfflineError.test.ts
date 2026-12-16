/**
 * TG-66 (review de la PR #239, gestio-errors): an error of the offline mode that is swallowed on
 * purpose still leaves a trace, with a stable code and no personal data.
 */
import { logOfflineError } from './logOfflineError';

let warn: jest.SpyInstance;

beforeEach(() => {
  warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  warn.mockRestore();
});

describe('logOfflineError', () => {
  it('logs the stable code and the message of an Error', () => {
    logOfflineError('OFFLINE_WIPE_FAILED', new Error('SQLITE_BUSY'));

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith('[offline] OFFLINE_WIPE_FAILED', 'SQLITE_BUSY');
  });

  it('logs the code with a placeholder for something that is not an Error', () => {
    logOfflineError('OFFLINE_WIPE_FAILED', { userId: 'u1' });

    expect(warn).toHaveBeenCalledWith('[offline] OFFLINE_WIPE_FAILED', 'unknown error');
  });
});
