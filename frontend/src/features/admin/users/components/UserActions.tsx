import { type InfiniteData, useQueryClient } from '@tanstack/react-query';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';

import { moveFocusTo } from '../../../../shared/a11y/moveFocusTo';
import { errorMessage, isAppError } from '../../../../shared/errors';
import { useTheme } from '../../../../shared/theme';
import { ConfirmDialog, QuietButton } from '../../../../shared/ui';
import { useCurrentUser } from '../../../auth/hooks/useCurrentUser';
import type { AdminUser, AdminUserPage } from '../../api/adminUsers';
import { adminUserKeys } from '../../hooks/useAdminUsers';
import { useReactivateUser, useSuspendUser } from '../../hooks/useAdminUserMutations';
import { type ReasonError, SuspendDialog } from './SuspendDialog';
import type { ScreenActions } from './UsersScreen';

type PressableNode = ComponentRef<typeof Pressable>;
type Dialog = 'suspend' | 'reactivate' | null;
type ListCache = InfiniteData<AdminUserPage, string | undefined>;
/** A reason the server refused: the dialog opens again with it and the error on the field. */
interface RefusedReason {
  text: string;
  error: ReasonError;
}

/** The error of a 422 about the reason, or null if the failure is about something else. */
function reasonErrorOf(error: unknown): ReasonError | null {
  if (!isAppError(error) || error.status !== 422) return null;
  if (error.code === 'SUSPENSION_REASON_EMPTY') return 'required';
  if (error.code === 'SUSPENSION_REASON_TOO_LONG') return 'tooLong';
  const about = error.fieldErrors?.some((item) => /(^|\.)reason$/.test(item.field));
  return error.code === 'VALIDATION_ERROR' && about ? 'invalid' : null;
}

/** Catalan elides «de» before a vowel or an «h»: «d'Eva», «de Pol». */
const STARTS_WITH_VOWEL = /^[aeiouhàèéíïòóúü]/i;
const MAX_SUSPEND_ACCESSIBLE_NAME_LENGTH = 24;

/**
 * What an administrator can do to one account (TG-78 criteris 13 i 14): «Suspèn» (reason, then
 * confirmation) on an active one and «Reactiva» (confirmation) on a suspended one; none on a
 * banned one. The row changes at once and goes back if the API fails. Success is announced in
 * the polite live region of the screen, because with a state filter on the row leaves the list
 * (then the focus goes to the title); an error, in the assertive one of the screen, because after
 * some errors (the account changed meanwhile) the row leaves or changes as well.
 */
export function UserActions({
  user,
  announce,
  alert,
  focusTitle,
}: { user: AdminUser } & ScreenActions) {
  const { t } = useTranslation();
  const { colors, spacing, typography } = useTheme();
  const me = useCurrentUser().data;
  const suspend = useSuspendUser();
  const reactivate = useReactivateUser();
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [refused, setRefused] = useState<RefusedReason | null>(null);
  const suspendButton = useRef<PressableNode>(null);
  const reactivateButton = useRef<PressableNode>(null);
  // The button to give the focus back to once the dialog is gone (never while it is open).
  const returnTo = useRef<Dialog>(null);
  // Bumped once an action has settled, so the effect below looks at `returnTo` again.
  const [settled, setSettled] = useState(0);
  // With a state filter on, the refetch after the action takes the row away before the focus
  // could go back: if it was still owed when the row leaves, it goes to the title of the page.
  useEffect(
    () => () => {
      if (returnTo.current !== null) focusTitle();
    },
    [focusTitle],
  );

  // Runs when the dialog closes, when the action settles and when the row changes: the new button
  // after a confirmation does not exist until the (optimistic) update has rendered, so if the
  // target is not there yet `returnTo` is kept and the next run tries again.
  useEffect(() => {
    if (dialog !== null || returnTo.current === null) return;
    const node = (returnTo.current === 'suspend' ? suspendButton : reactivateButton).current;
    if (!node) return;
    // Never throws, also on the web, which has neither `findNodeHandle` nor `sendAccessibilityEvent`.
    moveFocusTo(node);
    returnTo.current = null;
  }, [dialog, settled, user.status]);

  const name = user.display_name?.trim() || t('admin.users.noName');
  const suspendAccessibleName =
    name.length <= MAX_SUSPEND_ACCESSIBLE_NAME_LENGTH
      ? `${t('admin.users.actions.suspend')} ${name}`
      : t('admin.users.actions.suspendUser');

  // Until we know who we are, «Suspèn» stays off: it could be our own row.
  let disabledReason: string | undefined;
  if (me && user.id === me.id) disabledReason = t('admin.users.actions.disabled.self');
  else if (user.role === 'admin') disabledReason = t('admin.users.actions.disabled.admin');
  const suspendDisabled = !me || disabledReason !== undefined;

  // The state of the account in the list on screen, already refetched once the action has settled
  // (`onSettled` waits for it); undefined if the account is no longer in it.
  const statusNow = () => {
    const lists = queryClient.getQueriesData<ListCache>({
      queryKey: adminUserKeys.all,
      type: 'active',
    });
    for (const [, data] of lists)
      for (const page of data?.pages ?? []) {
        const found = page.items.find((item) => item.id === user.id);
        if (found) return found.status;
      }
    return undefined;
  };

  const open = (which: Exclude<Dialog, null>) => {
    alert('');
    announce('');
    setRefused(null);
    setDialog(which);
  };
  const cancel = () => {
    returnTo.current = dialog;
    setDialog(null);
  };

  const run = async (action: () => Promise<unknown>, success: string, reason?: string) => {
    const opener = dialog;
    setDialog(null);
    try {
      await action();
      announce(success);
      // On success the opener is gone: the focus goes to the button that takes its place.
      returnTo.current = opener === 'suspend' ? 'reactivate' : 'suspend';
    } catch (error) {
      // The server refused the reason: back to the field, with the text kept, and no message on
      // the screen (the error is on the field, where the person can fix it).
      const refusal = reason === undefined ? null : reasonErrorOf(error);
      if (refusal && reason !== undefined) {
        setRefused({ text: reason, error: refusal });
        setDialog('suspend');
        returnTo.current = null;
        setSettled((n) => n + 1);
        return;
      }
      alert(
        isAppError(error)
          ? errorMessage(t, error.code, error.retryable)
          : errorMessage(t, 'UNKNOWN', false),
      );
      // The error may mean the account changed meanwhile: the focus goes to the button the row has
      // now, and to the title if the row has none left or is no longer in the list.
      const now = statusNow();
      if (now === 'active') returnTo.current = 'suspend';
      else if (now === 'suspended') returnTo.current = 'reactivate';
      else {
        returnTo.current = null;
        focusTitle();
      }
    }
    setSettled((n) => n + 1);
  };

  return (
    <View style={{ gap: spacing.sm }}>
      {user.status === 'active' ? (
        <>
          <QuietButton
            buttonRef={suspendButton}
            label={t('admin.users.actions.suspend')}
            accessibilityLabel={suspendAccessibleName}
            accessibilityHint={disabledReason}
            disabled={suspendDisabled}
            onPress={() => open('suspend')}
          />
          {disabledReason ? (
            <Text style={[typography.caption, { color: colors.text.secondary }]}>
              {disabledReason}
            </Text>
          ) : null}
        </>
      ) : null}
      {user.status === 'suspended' ? (
        <QuietButton
          buttonRef={reactivateButton}
          label={t('admin.users.actions.reactivate')}
          accessibilityLabel={`${t('admin.users.actions.reactivate')} ${name}`}
          onPress={() => open('reactivate')}
        />
      ) : null}
      {dialog === 'suspend' ? (
        <SuspendDialog
          name={name}
          initialReason={refused?.text}
          initialError={refused?.error}
          onCancel={cancel}
          onConfirm={(reason) =>
            void run(
              () => suspend.mutateAsync({ userId: user.id, reason }),
              t('admin.users.feedback.suspended', { name }),
              reason,
            )
          }
        />
      ) : null}
      <ConfirmDialog
        visible={dialog === 'reactivate'}
        title={t('admin.users.reactivateDialog.title')}
        message={t('admin.users.reactivateDialog.message', { name })}
        confirmLabel={t('admin.users.reactivateDialog.confirm')}
        cancelLabel={t('admin.users.reactivateDialog.cancel')}
        onConfirm={() =>
          void run(
            () => reactivate.mutateAsync({ userId: user.id }),
            t('admin.users.feedback.reactivated', {
              name,
              context: STARTS_WITH_VOWEL.test(name) ? undefined : 'consonant',
            }),
          )
        }
        onCancel={cancel}
      />
    </View>
  );
}
