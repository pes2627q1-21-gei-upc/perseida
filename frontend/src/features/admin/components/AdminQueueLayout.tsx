import type { ComponentRef, ReactNode, RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { type AppError, errorMessage } from '../../../shared/errors';
import { type Theme, useTheme } from '../../../shared/theme';
import { QuietButton, StatusPanel } from '../../../shared/ui';

interface Props {
  title: string;
  titleRef: RefObject<ComponentRef<typeof View> | null>;
  filters: ReactNode;
  resolveError: AppError | null;
  resolveSuccessText: string | null;
  isPending: boolean;
  isError: boolean;
  error: AppError | null;
  onRetry: () => void;
  isEmpty: boolean;
  emptyText: string;
  hasItems: boolean;
  listLabel: string;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  onFetchNextPage: () => void;
  moreLabel: string;
  statusTexts: { loadingLabel: string; retry: string; retryHint: string };
  children: ReactNode;
}

/**
 * Shared layout for moderation and reports queues in the admin panel (TG-80, TG-812): solid
 * header with filters, inline resolution feedback, loading/error/empty states, list container,
 * and cursor pagination button.
 */
export function AdminQueueLayout({
  title,
  titleRef,
  filters,
  resolveError,
  resolveSuccessText,
  isPending,
  isError,
  error,
  onRetry,
  isEmpty,
  emptyText,
  hasItems,
  listLabel,
  hasNextPage,
  isFetchingNextPage,
  onFetchNextPage,
  moreLabel,
  statusTexts,
  children,
}: Props) {
  const { t } = useTranslation();
  const styles = queueStyles(useTheme());

  return (
    <View style={styles.page}>
      <View style={styles.header}>
        {/* The header is the view, so it can take the focus: on the web `tabIndex` is not for Text. */}
        <View ref={titleRef} accessible accessibilityRole="header" tabIndex={-1}>
          <Text style={styles.title}>{title}</Text>
        </View>
        {filters}
      </View>

      {resolveError && (
        <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>
          {errorMessage(t, resolveError.code, resolveError.retryable)}
        </Text>
      )}

      {resolveSuccessText && (
        <Text accessibilityLiveRegion="polite" style={styles.notice}>
          {resolveSuccessText}
        </Text>
      )}

      {isPending && <StatusPanel state="loading" texts={statusTexts} />}

      {isError && error && (
        <StatusPanel
          state="error"
          code={error.code}
          onRetry={error.retryable ? onRetry : undefined}
          texts={statusTexts}
        />
      )}

      {isEmpty && (
        <Text accessibilityLiveRegion="polite" style={styles.notice}>
          {emptyText}
        </Text>
      )}

      {hasItems && (
        <View accessibilityRole="list" accessibilityLabel={listLabel} style={styles.list}>
          {children}
        </View>
      )}

      {hasNextPage && (
        <View style={styles.more}>
          <QuietButton label={moreLabel} busy={isFetchingNextPage} onPress={onFetchNextPage} />
        </View>
      )}
    </View>
  );
}

// Purely visual styles, left out of mutation testing on purpose (convencions/testing.md).
// Stryker disable all
function queueStyles({ spacing, colors, typography, radii }: Theme) {
  // Solid, not glass: no new blur, and the contrast does not depend on the sky behind.
  const surface = {
    padding: spacing.md,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.surface.glassBorder,
    backgroundColor: colors.surface.glassSolid,
  } as const;
  return {
    page: { gap: spacing.lg },
    header: { ...surface, gap: spacing.md },
    title: { ...typography.headline, color: colors.text.primary },
    list: { gap: spacing.md },
    notice: { ...surface, ...typography.body, color: colors.text.primary },
    error: { ...surface, ...typography.body, color: colors.state.danger },
    more: { alignSelf: 'flex-start' },
  } as const;
}
// Stryker restore all
