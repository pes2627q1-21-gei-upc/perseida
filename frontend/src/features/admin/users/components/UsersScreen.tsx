import { type ComponentRef, type ReactNode, useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Text, TextInput, useWindowDimensions, View } from 'react-native';

import { moveFocusTo } from '../../../../shared/a11y/moveFocusTo';
import { focusRingShadow, type Theme, useTheme } from '../../../../shared/theme';
import { GelButton, GelSegmented, GlassPanel, StatusPanel } from '../../../../shared/ui';
import type { AdminUser, AdminUserStatus } from '../../api/adminUsers';
import { useAdminUsers } from '../../hooks/useAdminUsers';
import { formatMemberSince } from '../formatMemberSince';
import { useDebouncedValue } from '../useDebouncedValue';
import { StatusBadge } from './StatusBadge';
import { SuspensionDetail } from './SuspensionDetail';
import { UserAvatar } from './UserAvatar';

const SEARCH_DELAY_MS = 300;
/** The longest `q` the API takes (`GET /api/admin/users`): beyond it, it answers 422. */
const SEARCH_MAX_LENGTH = 100;
type StatusFilter = 'all' | AdminUserStatus;

/**
 * What the screen offers to the actions of a row. They live here, outside the rows, because with a
 * state filter on the row leaves the list once the action is done (review de la #231).
 */
export interface ScreenActions {
  /** Says `message` in the polite live region of the screen ('' empties it). */
  announce: (message: string) => void;
  /** Says `message` in the assertive error region of the screen ('' empties it). */
  alert: (message: string) => void;
  /** Gives the focus to the title of the page, for when the button that had it is gone. */
  focusTitle: () => void;
}

interface Props {
  /** What goes in each row or card of an account (suspend, reactivate): added by TG-692+. */
  renderActions?: (user: AdminUser, screen: ScreenActions) => ReactNode;
}

type RowProps = { users: AdminUser[]; screen: ScreenActions } & Props;

function useUserTexts() {
  const { t, i18n } = useTranslation();
  return {
    t,
    name: (user: AdminUser) => user.display_name?.trim() || t('admin.users.noName'),
    role: (user: AdminUser) => t(`admin.users.role.${user.role}`),
    since: (user: AdminUser) => formatMemberSince(user.created_at, i18n.language),
  };
}

function StatusCell({ user, actions }: { user: AdminUser; actions: ReactNode }) {
  const theme = useTheme();
  return (
    <View style={{ gap: theme.spacing.sm }}>
      <StatusBadge status={user.status} />
      {user.status === 'suspended' && user.suspension ? (
        <SuspensionDetail suspension={user.suspension} />
      ) : null}
      {actions}
    </View>
  );
}

function UserTable({ users, screen, renderActions }: RowProps) {
  const theme = useTheme();
  const { t, name, role, since } = useUserTexts();
  const styles = screenStyles(theme);
  const columns = ['name', 'email', 'role', 'status', 'memberSince'] as const;

  return (
    <View testID="users-table" role="table" aria-label={t('admin.users.list.label')}>
      <View role="row" style={styles.row}>
        {columns.map((column) => (
          <Text
            key={column}
            role="columnheader"
            style={[styles.cell, styles.headerText, column === 'status' && styles.wide]}
          >
            {t(`admin.users.columns.${column}`)}
          </Text>
        ))}
      </View>
      {users.map((user) => (
        <View key={user.id} testID={`user-row-${user.id}`} role="row" style={styles.rowBody}>
          <View testID="user-cell" role="cell" style={[styles.cell, styles.nameCell]}>
            <UserAvatar user={user} />
            <Text style={styles.strong}>{name(user)}</Text>
          </View>
          <View testID="user-cell" role="cell" style={styles.cell}>
            <Text style={styles.text}>{user.email}</Text>
          </View>
          <View testID="user-cell" role="cell" style={styles.cell}>
            <Text style={styles.text}>{role(user)}</Text>
          </View>
          <View testID="user-cell" role="cell" style={[styles.cell, styles.wide]}>
            <StatusCell user={user} actions={renderActions?.(user, screen)} />
          </View>
          <View testID="user-cell" role="cell" style={styles.cell}>
            <Text style={styles.text}>{since(user)}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

function UserCards({ users, screen, renderActions }: RowProps) {
  const theme = useTheme();
  const { t, name, role, since } = useUserTexts();
  const styles = screenStyles(theme);

  return (
    <View
      testID="users-cards"
      role="list"
      aria-label={t('admin.users.list.label')}
      style={styles.cards}
    >
      {users.map((user) => (
        <View key={user.id} testID={`user-card-${user.id}`} role="listitem" style={styles.card}>
          <View style={styles.nameCell}>
            <UserAvatar user={user} />
            <View style={styles.grow}>
              <Text style={styles.strong}>{name(user)}</Text>
              <Text style={styles.text}>{user.email}</Text>
            </View>
          </View>
          <Text style={styles.text}>{role(user)}</Text>
          <StatusCell user={user} actions={renderActions?.(user, screen)} />
          <Text style={styles.text}>
            {t('admin.users.columns.memberSince')}: {since(user)}
          </Text>
        </View>
      ))}
    </View>
  );
}

/**
 * List of accounts for administrators (TG-78): search, state filter, table from tablet width
 * (cards under it), states loading / empty / error and a «load more» button. The landmarks
 * (main, banner) belong to AdminShell.
 */
export function UsersScreen({ renderActions }: Props) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [searchFocused, setSearchFocused] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [failure, setFailure] = useState('');
  const title = useRef<ComponentRef<typeof View>>(null);
  // Stable, so a row does not think it is leaving each time the screen draws again.
  const focusTitle = useCallback(() => {
    if (title.current) moveFocusTo(title.current);
  }, []);
  const screenActions: ScreenActions = { announce: setFeedback, alert: setFailure, focusTitle };
  const q = useDebouncedValue(search.trim(), SEARCH_DELAY_MS);
  const query = useAdminUsers({ q, ...(status !== 'all' && { status }) });
  const styles = screenStyles(theme);

  const users = query.data?.pages.flatMap((page) => page.items) ?? [];
  const filtered = q !== '' || status !== 'all';
  const texts = {
    loadingLabel: t('admin.users.loading'),
    retry: t('admin.users.retry'),
    retryHint: t('admin.users.retryHint'),
  };

  // The error of «load more» or of a refetch keeps the list: retry asks for the next page if
  // there is one, otherwise it refetches.
  const retryLoaded = () => void (query.hasNextPage ? query.fetchNextPage() : query.refetch());

  let body: ReactNode;
  if (query.isPending) {
    body = <StatusPanel state="loading" texts={texts} />;
  } else if (query.isError && !query.data) {
    body = (
      <StatusPanel
        state="error"
        texts={texts}
        code={query.error.code}
        onRetry={query.error.retryable ? () => void query.refetch() : undefined}
      />
    );
  } else if (users.length === 0) {
    body = (
      <GlassPanel>
        <Text accessibilityLiveRegion="polite" style={styles.emptyText}>
          {t(filtered ? 'admin.users.empty.filtered' : 'admin.users.empty.none')}
        </Text>
      </GlassPanel>
    );
  } else {
    body = (
      <>
        {width >= theme.breakpoints.tablet ? (
          <UserTable users={users} screen={screenActions} renderActions={renderActions} />
        ) : (
          <UserCards users={users} screen={screenActions} renderActions={renderActions} />
        )}
        {query.isError ? (
          <StatusPanel
            state="error"
            texts={texts}
            code={query.error.code}
            onRetry={query.error.retryable ? retryLoaded : undefined}
          />
        ) : null}
        {query.hasNextPage && !query.isError ? (
          <GelButton
            label={t('admin.users.loadMore')}
            busy={query.isFetchingNextPage}
            onPress={() => void query.fetchNextPage()}
          />
        ) : null}
      </>
    );
  }

  return (
    <View style={styles.page}>
      <GlassPanel>
        <View style={styles.header}>
          {/* The header is the view, so it can take the focus: on the web `tabIndex` is not for Text. */}
          <View ref={title} accessible accessibilityRole="header" tabIndex={-1}>
            <Text style={styles.title}>{t('admin.users.title')}</Text>
          </View>
          <TextInput
            accessibilityRole="search"
            accessibilityLabel={t('admin.users.search.label')}
            placeholder={t('admin.users.search.placeholder')}
            placeholderTextColor={theme.colors.text.secondary}
            value={search}
            maxLength={SEARCH_MAX_LENGTH}
            // `maxLength` does not stop every paste on every platform: the text is cut here too.
            onChangeText={(text) => setSearch(text.slice(0, SEARCH_MAX_LENGTH))}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
            returnKeyType="search"
            autoCapitalize="none"
            autoCorrect={false}
            style={[
              styles.input,
              searchFocused && { boxShadow: focusRingShadow(theme.colors.focusRing) },
            ]}
          />
          {/* Four states do not fit in one line at 360 px: the filter goes on to a second one. */}
          <GelSegmented<StatusFilter>
            kind="choice"
            wrap
            accessibilityLabel={t('admin.users.filter.label')}
            value={status}
            onChange={setStatus}
            options={[
              { value: 'all', label: t('admin.users.filter.all') },
              { value: 'active', label: t('admin.users.filter.active') },
              { value: 'suspended', label: t('admin.users.filter.suspended') },
              { value: 'banned', label: t('admin.users.filter.banned') },
            ]}
          />
          {/* The region is there from the start, empty, so the count is announced when it fills. */}
          <View testID="users-count" accessibilityLiveRegion="polite" aria-live="polite">
            {query.data ? (
              <Text style={styles.text}>{t('admin.users.count', { count: users.length })}</Text>
            ) : null}
          </View>
          {/* The success of an action on a row: here and not in the row, which a filter can take away. */}
          <View testID="users-feedback" accessibilityLiveRegion="polite" aria-live="polite">
            {feedback ? <Text style={styles.text}>{feedback}</Text> : null}
          </View>
          {/* Its error too: after some errors (the account changed meanwhile) the row leaves as well. */}
          <View testID="users-error" accessibilityLiveRegion="assertive" aria-live="assertive">
            {failure ? (
              <Text accessibilityRole="alert" style={styles.error}>
                {failure}
              </Text>
            ) : null}
          </View>
        </View>
      </GlassPanel>
      {body}
    </View>
  );
}

// Purely visual styles, left out of mutation testing on purpose (convencions/testing.md).
// Stryker disable all
function screenStyles(theme: Theme) {
  const { spacing, colors, typography, radii } = theme;
  return {
    page: { gap: spacing.lg },
    header: { gap: spacing.md },
    title: { ...typography.headline, color: colors.text.primary },
    input: {
      minHeight: theme.touch.min,
      paddingHorizontal: spacing.md,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: colors.surface.glassBorder,
      backgroundColor: colors.surface.glassSolid,
      color: colors.text.primary,
      ...typography.body,
    },
    text: { ...typography.body, color: colors.text.primary },
    error: { ...typography.body, color: colors.state.danger },
    strong: { ...typography.bodyStrong, color: colors.text.primary, flexShrink: 1 },
    headerText: { ...typography.bodyStrong, color: colors.text.secondary },
    emptyText: { ...typography.body, textAlign: 'center', color: colors.text.primary },
    grow: { flex: 1 },
    // Rows and cards sit on a solid surface (glass is only for floating layers).
    row: { flexDirection: 'row', gap: spacing.md, paddingHorizontal: spacing.md },
    rowBody: {
      flexDirection: 'row',
      gap: spacing.md,
      alignItems: 'flex-start',
      padding: spacing.md,
      marginTop: spacing.sm,
      borderRadius: radii.lg,
      borderWidth: 1,
      borderColor: colors.surface.glassBorder,
      backgroundColor: colors.surface.glassSolid,
    },
    cell: { flex: 1, minWidth: 0 },
    wide: { flex: 2 },
    nameCell: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    cards: { gap: spacing.md },
    card: {
      gap: spacing.sm,
      padding: spacing.md,
      borderRadius: radii.lg,
      borderWidth: 1,
      borderColor: colors.surface.glassBorder,
      backgroundColor: colors.surface.glassSolid,
    },
  } as const;
}
// Stryker restore all
