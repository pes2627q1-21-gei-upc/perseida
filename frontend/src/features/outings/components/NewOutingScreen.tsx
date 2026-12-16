import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ConfirmDialog } from '../../../shared/ui';
import { useOutingLeaveGuard } from '../hooks/useOutingLeaveGuard';
import { useCreateOuting } from '../hooks/useOutings';
import { newOutingValues, type OutingFormValues, toDraft } from '../outingForm';
import { OutingForm } from './OutingForm';
import { OutingsFrame, ScrollColumn } from './OutingsFrame';

/**
 * Create an outing (TG-629). Opened from the outings of an event, it starts linked to that
 * event. Once created, its detail opens in place of this screen, so back does not return here.
 *
 * The tab layout keeps this screen mounted: `openedAt` changes each time the form is opened, and
 * only then does it start again. Coming back from another screen keeps what was typed (TG-868).
 */
export function NewOutingScreen({ eventId, openedAt }: { eventId?: string; openedAt?: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const create = useCreateOuting();
  const [changed, setChanged] = useState(false);
  const [formRevision, setFormRevision] = useState(0);
  // Taken again on each opening, so the proposed start is never an old one.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `openedAt` is what asks for new values
  const initial = useMemo(() => newOutingValues(eventId ?? null), [eventId, openedAt]);

  async function submit(values: OutingFormValues) {
    const created = await create.mutateAsync(toDraft(values));
    if (created) guard.leaveAfterSave(() => router.replace(`/outings/${created.id}`));
    // Kept to send later (TG-66): it has no detail yet, so back to where she came from.
    else guard.leaveAfterSave();
  }

  function leave() {
    if (router.canGoBack()) router.back();
    else router.replace('/outings');
  }

  const guard = useOutingLeaveGuard(changed, leave, () => {
    setChanged(false);
    setFormRevision((revision) => revision + 1);
  });

  return (
    <OutingsFrame title={t('outings.form.newTitle')} onBack={guard.askToLeave}>
      {(topInset) => (
        <>
          <ScrollColumn topInset={topInset}>
            <OutingForm
              key={`${openedAt}-${formRevision}`}
              initial={initial}
              onSubmit={submit}
              onDirtyChange={setChanged}
            />
          </ScrollColumn>
          <ConfirmDialog
            visible={guard.dialogVisible}
            title={t('outings.form.leave.title')}
            message={t('outings.form.leave.message')}
            cancelLabel={t('outings.form.leave.keep')}
            confirmLabel={t('outings.form.leave.discard')}
            onCancel={guard.cancel}
            onConfirm={guard.confirm}
          />
        </>
      )}
    </OutingsFrame>
  );
}
