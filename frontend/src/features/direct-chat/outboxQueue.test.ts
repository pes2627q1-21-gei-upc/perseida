// TG-66 criteri 3 (review de la PR #250): with the socket closed, a direct message waits and the
// writes made after it still go out. The real executor and the real outbox.
import { drain, enqueue, listByResource, registerExecutor } from '../../shared/offline/outbox';
import { getSocketState, send } from '../../shared/realtime/socketClient';
import { registerDirectChatExecutors } from './outbox';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));

jest.mock('../../shared/realtime/socketClient', () => ({
  ...jest.requireActual('../../shared/realtime/socketClient'),
  send: jest.fn(),
  getSocketState: jest.fn(),
}));

it('a dm.message with the socket closed does not hold back a later REST write', async () => {
  jest.mocked(getSocketState).mockReturnValue({ status: 'closed', error: null });
  const answer = jest.fn(async () => undefined);
  registerDirectChatExecutors();
  registerExecutor('quiz.answer', { send: answer, invalidates: () => [] });
  await enqueue('u1', {
    kind: 'dm.message',
    resourceKey: 'c-1',
    payload: { conversation_id: 'c-1', text: 'Hola' },
    idempotencyKey: 'cid-1',
  });
  await enqueue('u1', { kind: 'quiz.answer', resourceKey: 'q1', payload: {} });

  await drain('u1');

  expect(answer).toHaveBeenCalledTimes(1);
  expect(send).not.toHaveBeenCalled();
  expect(
    (await listByResource('u1', 'c-1', 'dm.message')).map((entry) => [entry.kind, entry.status]),
  ).toEqual([['dm.message', 'pending']]);
});
