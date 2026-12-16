import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ConfirmDialog } from '../../../shared/ui';
import { useOutingLeaveGuard } from '../hooks/useOutingLeaveGuard';
import { useOuting, useUpdateOuting } from '../hooks/useOutings';
import { type OutingFormValues, outingToValues, toChanges } from '../outingForm';
import { OutingForm } from './OutingForm';
import { OutingsFrame, ScrollColumn } from './OutingsFrame';
import { OutingsStatus } from './OutingsStatus';

/**
 * Edit an outing (TG-629): the form with its values; only what changed is sent. `openedAt`
 * changes each time it is opened, so the form starts again from the saved values (TG-868).
 */
export function EditOutingScreen({ id, openedAt }: { id: string; openedAt?: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const outing = useOuting(id);
  const update = useUpdateOuting(id);
  const [changed, setChanged] = useState(false);
  const [formRevision, setFormRevision] = useState(0);
  const initial = useMemo(
    () => (outing.data ? outingToValues(outing.data) : undefined),
    [outing.data],
  );

  function leave() {
    // Opened from a link there is nowhere to go back to: show the outing instead.
    if (router.canGoBack()) router.back();
    else router.replace(`/outings/${id}`);
  }

  const guard = useOutingLeaveGuard(changed, leave, () => {
    setChanged(false);
    setFormRevision((revision) => revision + 1);
  });

  async function submit(values: OutingFormValues) {
    if (!initial) return;
    const changes = toChanges(values, initial);
    // Nothing changed: there is nothing to send, and the dates are not checked again.
    if (Object.keys(changes).length > 0) await update.mutateAsync(changes);
    guard.leaveAfterSave();
  }

  return (
    <OutingsFrame title={t('outings.form.editTitle')} onBack={guard.askToLeave}>
      {(topInset) => (
        <>
          {initial && (
            <ScrollColumn topInset={topInset}>
              <OutingForm
                key={`${id}-${openedAt}-${formRevision}`}
                initial={initial}
                editing
                onSubmit={submit}
                onDirtyChange={setChanged}
              />
            </ScrollColumn>
          )}
          {outing.isPending && <OutingsStatus state="loading" />}
          {outing.isError && (
            <OutingsStatus
              state="error"
              code={outing.error.code}
              onRetry={outing.error.retryable ? () => void outing.refetch() : undefined}
            />
          )}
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
