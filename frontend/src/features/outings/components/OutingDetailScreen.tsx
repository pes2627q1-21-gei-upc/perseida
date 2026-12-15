import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { errorMessage, isAppError } from '../../../shared/errors';
import { UpdatedAt } from '../../../shared/offline/UpdatedAt';
import { useTheme } from '../../../shared/theme';
import { ConfirmDialog } from '../../../shared/ui';
import { useAnnounceOnIos } from '../../../shared/a11y/useAnnounceOnIos';
import { useCurrentUser } from '../../auth/hooks/useCurrentUser';
import { ContentMenu } from '../../reports/components/ContentMenu';
import { useAddOutingToCalendar } from '../hooks/useAddOutingToCalendar';
import { useDeleteOuting, useJoinOuting, useLeaveOuting, useOuting } from '../hooks/useOutings';
import { OutingDetail } from './OutingDetail';
import { OutingsFrame, ScrollColumn } from './OutingsFrame';
import { OutingsStatus } from './OutingsStatus';

/** What went wrong with an action: announced as an alert under the outing, which stays. */
interface Failure {
  code: string;
  retryable: boolean;
}

function toFailure(error: unknown): Failure {
  return isAppError(error)
    ? { code: error.code, retryable: error.retryable }
    : { code: 'GENERIC_FINAL', retryable: false };
}

/**
 * One outing (TG-629): its detail and, for its author only, the buttons to edit it and to
 * delete it, asking first. Who the author is comes from the session, not from the screen:
 * until it is known nobody gets the buttons, and the server has the last word (403).
 * Anybody can take part in it (TG-668): join, leave (not the author) and open its chat, which
 * only those who are in have. What happened is said under the outing, to be read out.
 */
export function OutingDetailScreen({ id }: { id: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const { colors, spacing, typography } = useTheme();
  const outing = useOuting(id);
  const me = useCurrentUser();
  const remove = useDeleteOuting();
  const join = useJoinOuting(id);
  const leave = useLeaveOuting(id);
  const calendar = useAddOutingToCalendar();
  const [confirming, setConfirming] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [notice, setNotice] = useState<'joined' | 'left' | null>(null);
  const noticeText = notice ? t(`outings.detail.${notice}`) : undefined;
  useAnnounceOnIos(noticeText);
  const failureText = failure ? errorMessage(t, failure.code, failure.retryable) : undefined;
  useAnnounceOnIos(failureText);
  const isAuthor = Boolean(outing.data && me.data && me.data.id === outing.data.author.id);

  // Only once it is known who is looking: the author must never be offered to report their own.
  const reportableId =
    outing.data && me.data && me.data.id !== outing.data.author.id ? outing.data.id : null;

  async function confirmDelete() {
    try {
      await remove.mutateAsync(id);
      setConfirming(false);
      // Opened from a link there is no list to go back to: go to the outings of the person.
      if (router.canGoBack()) router.back();
      else router.replace('/outings');
    } catch (error) {
      setConfirming(false);
      setFailure(toFailure(error));
    }
  }

  function addToCalendar() {
    setFailure(null);
    setNotice(null);
    calendar.mutate(id, { onError: (error) => setFailure(toFailure(error)) });
  }

  // Two quick taps are one: the button only turns busy once the mutation has told it so.
  const changing = useRef(false);
  async function changeMembership(change: 'joined' | 'left') {
    if (changing.current) return;
    changing.current = true;
    setFailure(null);
    setNotice(null);
    try {
      await (change === 'joined' ? join : leave).mutateAsync();
      setNotice(change);
    } catch (error) {
      setFailure(toFailure(error));
    } finally {
      changing.current = false;
    }
  }

  return (
    <OutingsFrame title={t('outings.myTitle')}>
      {(topInset) => (
        <>
          {outing.data && (
            <ScrollColumn topInset={topInset}>
              <View style={{ gap: spacing.md }}>
                <UpdatedAt at={outing.dataUpdatedAt} />
                <OutingDetail
                  outing={outing.data}
                  isAuthor={isAuthor}
                  onEdit={() =>
                    router.push({
                      pathname: '/outings/[id]/edit',
                      params: { id, openedAt: String(Date.now()) },
                    })
                  }
                  onDelete={() => {
                    setFailure(null);
                    setNotice(null);
                    setConfirming(true);
                  }}
                  // Who the person is must be known: the author is never offered to leave.
                  membership={
                    !me.isSuccess
                      ? undefined
                      : {
                          busy: join.isPending || leave.isPending,
                          onJoin: () => void changeMembership('joined'),
                          onLeave: () => void changeMembership('left'),
                          onOpenChat: () => router.push(`/chat/outing/${id}`),
                          onAddToCalendar: addToCalendar,
                          addingToCalendar: calendar.isPending,
                        }
                  }
                />
                {noticeText ? (
                  <Text
                    accessibilityLiveRegion="polite"
                    style={[typography.body, { color: colors.text.primary }]}
                  >
                    {noticeText}
                  </Text>
                ) : null}
                {reportableId ? (
                  <ContentMenu contentType="outing" contentId={reportableId} />
                ) : null}
                {failureText ? (
                  <Text
                    accessibilityRole="alert"
                    accessibilityLiveRegion="polite"
                    style={[typography.body, { color: colors.state.danger }]}
                  >
                    {failureText}
                  </Text>
                ) : null}
              </View>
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
            visible={confirming}
            title={t('outings.delete.title')}
            message={t('outings.delete.message')}
            confirmLabel={t('outings.delete.confirm')}
            cancelLabel={t('outings.delete.cancel')}
            busy={remove.isPending}
            onConfirm={() => void confirmDelete()}
            onCancel={() => setConfirming(false)}
          />
        </>
      )}
    </OutingsFrame>
  );
}
