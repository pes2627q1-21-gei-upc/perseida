// TG-949: the executors of the chat send a photo: it is uploaded first and the frame carries its
// reference. A retry of the frame does not upload it again.
import { AppError } from '../../shared/errors';
import type { OutboxEntry, OutboxExecutor } from '../../shared/offline/outbox';
import { registerExecutor } from '../../shared/offline/outbox';
import { getSocketState, send } from '../../shared/realtime/socketClient';
import { registerDirectChatExecutors } from '../direct-chat/outbox';
import { uploadChatImage } from './api/chatImage';
import { registerChatExecutors } from './outbox';

jest.mock('../../shared/offline/outbox', () => ({
  ...jest.requireActual('../../shared/offline/outbox'),
  registerExecutor: jest.fn(),
}));
jest.mock('../../shared/realtime/socketClient', () => ({
  ...jest.requireActual('../../shared/realtime/socketClient'),
  send: jest.fn(),
  getSocketState: jest.fn(),
}));
jest.mock('./api/chatImage', () => ({ uploadChatImage: jest.fn() }));

type AckExecutor = Omit<OutboxExecutor, 'send'> & {
  send: (entry: OutboxEntry) => Promise<unknown>;
};

const AT = '2026-12-15T21:31:00.000Z';
const IMAGE = { uri: 'file:///lluna.jpg', name: 'lluna.jpg', type: 'image/jpeg' };

function executor(kind: string): AckExecutor {
  registerChatExecutors();
  registerDirectChatExecutors();
  const call = jest.mocked(registerExecutor).mock.calls.find(([registered]) => registered === kind);
  return call![1] as unknown as AckExecutor;
}

function entryOf(kind: string, payload: Record<string, unknown>, key = 'cid-1'): OutboxEntry {
  return {
    id: 1,
    userId: 'u1',
    kind,
    resourceKey: kind === 'chat.message' ? 'chat:event:e1' : 'conv-1',
    payload,
    idempotencyKey: key,
    clientUpdatedAt: AT,
    status: 'sending',
    errorCode: null,
    attempts: 0,
    createdAt: AT,
  };
}

function ackFrame(type: string) {
  return { type, id: 'req-1', payload: { id: 'srv-1', sent_at: AT } };
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getSocketState).mockReturnValue({ status: 'open', error: null });
  jest
    .mocked(uploadChatImage)
    .mockResolvedValue({ image: 'chat/0193.jpg', image_url: '/media/chat/0193.jpg' });
});

describe.each([
  ['chat.message', 'message'],
  ['dm.message', 'dm.send'],
])('the executor of %s with a photo (TG-949)', (kind, frameType) => {
  it('uploads the photo, sends its reference with the text and answers with its address', async () => {
    jest.mocked(send).mockResolvedValue(ackFrame(frameType) as never);

    const ack = await executor(kind).send(
      entryOf(kind, { target: 'chat:event:e1', text: 'Mira', image: IMAGE }),
    );

    expect(uploadChatImage).toHaveBeenCalledWith(IMAGE);
    const frame = jest.mocked(send).mock.calls[0]![0] as { payload: Record<string, unknown> };
    expect(frame.payload).toMatchObject({
      text: 'Mira',
      image: 'chat/0193.jpg',
      client_message_id: 'cid-1',
    });
    expect(ack).toMatchObject({ id: 'srv-1', image_url: '/media/chat/0193.jpg' });
  });

  it('sends a photo with no text', async () => {
    jest.mocked(send).mockResolvedValue(ackFrame(frameType) as never);

    await executor(kind).send(
      entryOf(kind, { target: 'chat:event:e1', text: '', image: IMAGE }, 'cid-2'),
    );

    const frame = jest.mocked(send).mock.calls[0]![0] as { payload: Record<string, unknown> };
    expect(frame.payload).toMatchObject({ text: '', image: 'chat/0193.jpg' });
  });

  it('does not upload a message without a photo', async () => {
    jest.mocked(send).mockResolvedValue(ackFrame(frameType) as never);

    await executor(kind).send(entryOf(kind, { target: 'chat:event:e1', text: 'Hola' }, 'cid-3'));

    expect(uploadChatImage).not.toHaveBeenCalled();
    const frame = jest.mocked(send).mock.calls[0]![0] as { payload: Record<string, unknown> };
    expect(frame.payload).not.toHaveProperty('image');
  });

  it('keeps the upload when the frame fails: the retry sends the same reference without uploading again', async () => {
    jest
      .mocked(send)
      .mockRejectedValueOnce(
        new AppError({ kind: 'network', code: 'NETWORK_ERROR', retryable: true }),
      )
      .mockResolvedValueOnce(ackFrame(frameType) as never);
    const entry = entryOf(kind, { target: 'chat:event:e1', text: '', image: IMAGE }, 'cid-4');

    await expect(executor(kind).send(entry)).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
    await executor(kind).send(entry);

    expect(uploadChatImage).toHaveBeenCalledTimes(1);
    const second = jest.mocked(send).mock.calls[1]![0] as { payload: Record<string, unknown> };
    expect(second.payload).toMatchObject({ image: 'chat/0193.jpg', client_message_id: 'cid-4' });
  });

  it('does not send the frame when the upload fails, and the error keeps its code', async () => {
    jest
      .mocked(uploadChatImage)
      .mockRejectedValue(
        new AppError({ kind: 'http', code: 'IMAGE_TOO_LARGE', status: 413, retryable: false }),
      );

    await expect(
      executor(kind).send(
        entryOf(kind, { target: 'chat:event:e1', text: '', image: IMAGE }, 'cid-5'),
      ),
    ).rejects.toMatchObject({ code: 'IMAGE_TOO_LARGE' });

    expect(send).not.toHaveBeenCalled();
  });
});
