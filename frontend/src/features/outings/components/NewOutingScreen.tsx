import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import { useCreateOuting } from '../hooks/useOutings';
import { useVisit } from '../hooks/useVisit';
import { newOutingValues, type OutingFormValues, toDraft } from '../outingForm';
import { OutingForm } from './OutingForm';
import { OutingsFrame, ScrollColumn } from './OutingsFrame';

/**
 * Create an outing (TG-629). Opened from the outings of an event, it starts linked to that
 * event. Once created, its detail opens in place of this screen, so back does not return here.
 */
export function NewOutingScreen({ eventId }: { eventId?: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const create = useCreateOuting();
  const visit = useVisit();
  // Taken again on each visit, so the proposed start is never an old one.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `visit` is what asks for new values
  const initial = useMemo(() => newOutingValues(eventId ?? null), [eventId, visit]);

  async function submit(values: OutingFormValues) {
    const created = await create.mutateAsync(toDraft(values));
    if (created) router.replace(`/outings/${created.id}`);
    // Kept to send later (TG-66): it has no detail yet, so back to where she came from.
    else if (router.canGoBack()) router.back();
    else router.replace('/outings');
  }

  return (
    <OutingsFrame title={t('outings.form.newTitle')}>
      {(topInset) => (
        <ScrollColumn topInset={topInset}>
          <OutingForm key={visit} initial={initial} onSubmit={submit} />
        </ScrollColumn>
      )}
    </OutingsFrame>
  );
}
