import { ackedStatus, isModerationStatus, moderationStatusUpdate } from './moderationStatus';

describe('tg812 moderation status: rejected is a status the client knows (TG-812)', () => {
  it('tg812 rejected is recognised, also in an ack', () => {
    expect(isModerationStatus('rejected')).toBe(true);
    expect(ackedStatus('rejected')).toBe('rejected');
  });

  it('tg812 a moderation.status frame that says rejected is read', () => {
    const payload = {
      content_type: 'post',
      content_id: 'p1',
      moderation_status: 'rejected',
    };

    expect(moderationStatusUpdate({ type: 'moderation.status', payload })).toEqual(payload);
  });
});
