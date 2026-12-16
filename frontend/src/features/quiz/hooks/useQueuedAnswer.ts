import { useEffect, useState } from 'react';

import { listByResource, subscribe } from '../../../shared/offline/outbox';
import { useCurrentUser } from '../../auth/hooks/useCurrentUser';

/**
 * The option of the answer to the question still waiting in the outbox (TG-66), or null. Read from
 * the outbox, so it is also there after leaving the screen or closing the app. A refused answer
 * does not count: the question can be answered again.
 */
export function useQueuedAnswer(questionId: string | undefined): number | null {
  // Only reads who is signed in: the layout asks for it.
  const userId = useCurrentUser(false).data?.id;
  const [queued, setQueued] = useState<{ questionId: string; option: number } | null>(null);

  useEffect(() => {
    if (!userId || !questionId) return;
    let active = true;
    const read = () => {
      listByResource(userId, questionId, 'quiz.answer')
        .then((entries) => {
          if (!active) return;
          const entry = entries.find((candidate) => candidate.status !== 'failed');
          setQueued(entry ? { questionId, option: entry.payload.chosenOption as number } : null);
        })
        // Without the outbox the screen behaves as with nothing queued.
        .catch(() => undefined);
    };
    read();
    const stop = subscribe(read);
    return () => {
      active = false;
      stop();
    };
  }, [userId, questionId]);

  return queued && queued.questionId === questionId ? queued.option : null;
}
