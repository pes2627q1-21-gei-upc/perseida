import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AccessibilityInfo, findNodeHandle, Pressable, Text, View } from 'react-native';

import { errorMessage, isAppError } from '../../../../shared/errors';
import { useTheme } from '../../../../shared/theme';
import { ConfirmDialog, QuietButton } from '../../../../shared/ui';
import { useCurrentUser } from '../../../auth/hooks/useCurrentUser';
import type { AdminUser } from '../../api/adminUsers';
import { useReactivateUser, useSuspendUser } from '../../hooks/useAdminUserMutations';
import { SuspendDialog } from './SuspendDialog';
import type { ScreenActions } from './UsersScreen';

type PressableNode = ComponentRef<typeof Pressable>;
type Dialog = 'suspend' | 'reactivate' | null;

interface Failure {
  code: string;
  retryable: boolean;
}

/** Catalan elides «de» before a vowel or an «h»: «d'Eva», «de Pol». */
const STARTS_WITH_VOWEL = /^[aeiouhàèéíïòóúü]/i;

/** The `ref` of a button as the focus target: a DOM node on the web, a native tag elsewhere. */
function giveFocusTo(node: PressableNode | null) {
  if (!node) return;
  (node as unknown as { focus?: () => void }).focus?.();
  const target = findNodeHandle(node) ?? node;
  AccessibilityInfo.sendAccessibilityEvent(target as never, 'focus');
}

/**
 * What an administrator can do to one account (TG-78 criteris 13 i 14): «Suspèn» (reason, then
 * confirmation) on an active one and «Reactiva» (confirmation) on a suspended one; none on a
 * banned one. The row changes at once and goes back if the API fails. Success is announced in
 * the polite live region of the screen, because with a state filter on the row leaves the list
 * (then the focus goes to the title); an error, in an assertive one inside the row, which stays.
 */
export function UserActions({ user, announce, focusTitle }: { user: AdminUser } & ScreenActions) {
  const { t } = useTranslation();
  const { colors, spacing, typography } = useTheme();
  const me = useCurrentUser().data;
  const suspend = useSuspendUser();
  const reactivate = useReactivateUser();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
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
    giveFocusTo(node);
    returnTo.current = null;
  }, [dialog, settled, user.status]);

  const name = user.display_name?.trim() || t('admin.users.noName');

  // Until we know who we are, «Suspèn» stays off: it could be our own row.
  let disabledReason: string | undefined;
  if (me && user.id === me.id) disabledReason = t('admin.users.actions.disabled.self');
  else if (user.role === 'admin') disabledReason = t('admin.users.actions.disabled.admin');
  const suspendDisabled = !me || disabledReason !== undefined;

  const open = (which: Exclude<Dialog, null>) => {
    setFailure(null);
    announce('');
    setDialog(which);
  };
  const cancel = () => {
    returnTo.current = dialog;
    setDialog(null);
  };

  const run = async (action: () => Promise<unknown>, success: string) => {
    const opener = dialog;
    setDialog(null);
    try {
      await action();
      announce(success);
      // On success the opener is gone: the focus goes to the button that takes its place.
      returnTo.current = opener === 'suspend' ? 'reactivate' : 'suspend';
    } catch (error) {
      returnTo.current = opener;
      setFailure(
        isAppError(error)
          ? { code: error.code, retryable: error.retryable }
          : { code: 'UNKNOWN', retryable: false },
      );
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
          onPress={() => open('reactivate')}
        />
      ) : null}
      {failure ? (
        <Text
          accessibilityRole="alert"
          accessibilityLiveRegion="assertive"
          style={[typography.body, { color: colors.state.danger }]}
        >
          {errorMessage(t, failure.code, failure.retryable)}
        </Text>
      ) : null}
      {dialog === 'suspend' ? (
        <SuspendDialog
          name={name}
          onCancel={cancel}
          onConfirm={(reason) =>
            void run(
              () => suspend.mutateAsync({ userId: user.id, reason }),
              t('admin.users.feedback.suspended', { name }),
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
