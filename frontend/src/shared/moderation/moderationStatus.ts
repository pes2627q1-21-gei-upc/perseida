import type { components } from '../api/schema';
import type { ServerFrame } from '../realtime';

/** Where a message or a post is in its moderation (TG-81). */
export type ModerationStatus = components['schemas']['ModerationStatus'];

/** A `moderation.status` frame: the verdict on something the user wrote (TG-81). */
export interface ModerationStatusUpdate {
  content_type: 'chat_message' | 'direct_message' | 'post';
  content_id: string;
  moderation_status: ModerationStatus;
}

const CONTENT_TYPES: readonly unknown[] = ['chat_message', 'direct_message', 'post'];
const STATUSES: readonly unknown[] = ['pending', 'in_review', 'approved', 'rejected'];

export function isModerationStatus(value: unknown): value is ModerationStatus {
  return STATUSES.includes(value);
}

/** The status an ack says: pending when it says none the client knows (a new message waits). */
export function ackedStatus(value: unknown): ModerationStatus {
  return isModerationStatus(value) ? value : 'pending';
}

/** The update a `moderation.status` frame carries, checked: the socket is not typed. */
export function moderationStatusUpdate(frame: ServerFrame): ModerationStatusUpdate | undefined {
  const payload = frame.payload;
  if (
    frame.type !== 'moderation.status' ||
    !payload ||
    !CONTENT_TYPES.includes(payload.content_type) ||
    typeof payload.content_id !== 'string' ||
    !isModerationStatus(payload.moderation_status)
  )
    return undefined;
  return {
    content_type: payload.content_type as ModerationStatusUpdate['content_type'],
    content_id: payload.content_id,
    moderation_status: payload.moderation_status,
  };
}
