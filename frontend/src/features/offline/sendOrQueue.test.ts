// TG-66: a write goes to the API, or to the outbox of the person without connection or after a
// network failure. Queued with connection, the outbox sends it at once (review of the PR 3).
import { onlineManager, QueryClient } from '@tanstack/react-query';

import { mockUserProfile } from '../../../__mocks__/profile';
import { AppError, networkError } from '../../shared/errors';
import { drain, enqueue } from '../../shared/offline/outbox';
import { showToast } from '../../shared/ui/Toast';
import { currentUserKeys } from '../auth/currentUserKeys';
import { sendOrQueue } from './sendOrQueue';

jest.mock('../../shared/offline/outbox', () => ({
  ...jest.requireActual('../../shared/offline/outbox'),
  enqueue: jest.fn(async () => null),
  drain: jest.fn(async () => undefined),
}));
jest.mock('../../shared/ui/Toast', () => ({ showToast: jest.fn() }));

const USER_ID = mockUserProfile.id;
const operation = { kind: 'outing.update', resourceKey: 'o1', payload: { title: 'Nou' } };
let client: QueryClient;

beforeEach(() => {
  client = new QueryClient();
  client.setQueryData(currentUserKeys.me(), mockUserProfile);
});

afterEach(() => {
  onlineManager.setOnline(true);
  client.clear();
  jest.clearAllMocks();
});

describe('sendOrQueue (TG-66)', () => {
  it('with connection returns what the API gives and queues nothing', async () => {
    await expect(sendOrQueue(client, operation, async () => 'sent')).resolves.toBe('sent');

    expect(enqueue).not.toHaveBeenCalled();
    expect(drain).not.toHaveBeenCalled();
  });

  it('after a network failure with connection, queues it and drains the outbox of the person', async () => {
    const result = await sendOrQueue(client, operation, async () => {
      throw networkError();
    });

    expect(result).toBeNull();
    expect(enqueue).toHaveBeenCalledWith(USER_ID, operation);
    // Nothing else would send it: the connection did not change.
    expect(drain).toHaveBeenCalledWith(USER_ID);
    expect(jest.mocked(drain).mock.invocationCallOrder[0]).toBeGreaterThan(
      jest.mocked(enqueue).mock.invocationCallOrder[0]!,
    );
    expect(showToast).toHaveBeenCalledTimes(1);
  });

  it('logs, with a stable code, a drain that fails after queueing (review de la PR #248)', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    jest.mocked(drain).mockRejectedValueOnce(new Error('disk full'));

    await sendOrQueue(client, operation, async () => {
      throw networkError();
    });
    await new Promise<void>((resolve) => setImmediate(() => resolve()));

    expect(warn).toHaveBeenCalledWith('[offline] OUTBOX_DRAIN_FAILED', 'disk full');
    warn.mockRestore();
  });

  it('without connection queues it without calling the API', async () => {
    onlineManager.setOnline(false);
    const send = jest.fn(async () => 'sent');

    await expect(sendOrQueue(client, operation, send)).resolves.toBeNull();

    expect(send).not.toHaveBeenCalled();
    expect(enqueue).toHaveBeenCalledWith(USER_ID, operation);
  });

  it('does not show the toast when asked not to (the screen says it itself)', async () => {
    onlineManager.setOnline(false);

    await sendOrQueue(client, operation, async () => 'sent', false);

    expect(showToast).not.toHaveBeenCalled();
  });

  it('with nobody in the cache, throws the network error and queues nothing', async () => {
    client.removeQueries({ queryKey: currentUserKeys.me() });
    const error = networkError();

    await expect(
      sendOrQueue(client, operation, async () => {
        throw error;
      }),
    ).rejects.toBe(error);

    expect(enqueue).not.toHaveBeenCalled();
    expect(drain).not.toHaveBeenCalled();
  });

  it('throws a 5xx with connection and does not queue it', async () => {
    const error = new AppError({
      kind: 'http',
      code: 'INTERNAL_ERROR',
      status: 503,
      retryable: true,
    });

    await expect(
      sendOrQueue(client, operation, async () => {
        throw error;
      }),
    ).rejects.toBe(error);

    expect(enqueue).not.toHaveBeenCalled();
  });

  it('throws an error that is not an AppError and does not queue it', async () => {
    const error = new TypeError('boom');

    await expect(
      sendOrQueue(client, operation, async () => {
        throw error;
      }),
    ).rejects.toBe(error);

    expect(enqueue).not.toHaveBeenCalled();
  });
});
