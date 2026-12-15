import { zodResolver } from '@hookform/resolvers/zod';
import { Trash } from 'phosphor-react-native';
import { useEffect, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { z } from 'zod';

import { useAnnounceOnIos } from '../../../shared/a11y/useAnnounceOnIos';
import { errorMessage, isAppError } from '../../../shared/errors';
import { type Theme, useTheme } from '../../../shared/theme';
import { ActionIconButton, ConfirmDialog, GelButton, QuietButton } from '../../../shared/ui';
import { formatEventDateTime } from '../../events/formatEvent';
import { authorName } from '../authorName';
import { useCreateComment, useDeleteComment, usePostComments } from '../hooks/useFeed';
import { useIsWide } from '../../events/useIsWide';
import { useSwipeToDismiss } from '../hooks/useSwipeToDismiss';
import { FeedModalShell } from './FeedModalShell';

export const COMMENT_MAX_LENGTH = 500;

/** Characters as the server counts them (code points), so an emoji counts once, not twice. */
function characterCount(text: string): number {
  return [...text.trim()].length;
}

/** Codes of the text field: the client and the server share them, so they share their text. */
const TEXT_CODES = ['COMMENT_TEXT_EMPTY', 'COMMENT_TEXT_TOO_LONG'];

// Convenience validation only: the messages are error codes, translated with errorMessage.
const schema = z.object({
  text: z
    .string()
    .trim()
    .min(1, 'COMMENT_TEXT_EMPTY')
    .refine((text) => characterCount(text) <= COMMENT_MAX_LENGTH, 'COMMENT_TEXT_TOO_LONG'),
});
type FormValues = z.input<typeof schema>;

export interface PostCommentsModalProps {
  postId: string | null;
  currentUserId: string | undefined;
  onClose: () => void;
}

/**
 * Comments sheet for a feed post (TG-860). Returns null when `postId` is null so no empty
 * Modal mounts and no query runs (TG-671).
 */
export function PostCommentsModal({ postId, currentUserId, onClose }: PostCommentsModalProps) {
  if (postId === null) return null;
  return (
    <PostCommentsModalContent postId={postId} currentUserId={currentUserId} onClose={onClose} />
  );
}

interface ContentProps {
  postId: string;
  currentUserId: string | undefined;
  onClose: () => void;
}

function PostCommentsModalContent({ postId, currentUserId, onClose }: ContentProps) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const styles = createStyles(theme);

  const commentsQuery = usePostComments(postId, true);
  const createComment = useCreateComment(postId);
  const deleteComment = useDeleteComment(postId);

  const { control, handleSubmit, reset, setError, clearErrors, formState } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { text: '' },
  });
  const [focused, setFocused] = useState(false);
  const [submitError, setSubmitError] = useState<string | undefined>(undefined);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  const length = characterCount(useWatch({ control, name: 'text' }));
  const tooLong = length > COMMENT_MAX_LENGTH;
  const fieldCode = tooLong ? 'COMMENT_TEXT_TOO_LONG' : formState.errors.text?.message;
  const fieldError = fieldCode ? errorMessage(t, fieldCode, false) : undefined;
  const deleteError = deleteComment.error
    ? errorMessage(t, deleteComment.error.code, deleteComment.error.retryable)
    : undefined;
  const formError = fieldError ?? submitError ?? deleteError;
  useAnnounceOnIos(formError);

  const items = commentsQuery.data?.pages.flatMap((page) => page.items) ?? [];
  const loadError = commentsQuery.isError
    ? errorMessage(t, commentsQuery.error.code, commentsQuery.error.retryable)
    : undefined;
  useAnnounceOnIos(loadError);

  const submit = handleSubmit(async ({ text }) => {
    setSubmitError(undefined);
    deleteComment.reset();
    try {
      await createComment.mutateAsync(text);
      reset({ text: '' });
    } catch (error) {
      if (isAppError(error) && TEXT_CODES.includes(error.code)) {
        setError('text', { message: error.code });
      } else {
        setSubmitError(
          isAppError(error)
            ? errorMessage(t, error.code, error.retryable)
            : errorMessage(t, 'GENERIC_FINAL', false),
        );
      }
    }
  });

  // TG-940: the sheet closes by swipe down, by the accessible escape action and, on the web,
  // by Escape. The close button is gone, so these three are the only ways out.
  const swipe = useSwipeToDismiss(onClose);
  // The swipe belongs to the bottom sheet only: on a wide screen the card closes with its button.
  const wide = useIsWide();
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const onKeyDown = (event: KeyboardEvent) => {
      // While the delete confirmation is open, Escape cancels it and must not close the sheet.
      if (event.key === 'Escape' && pendingDeleteId === null) onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose, pendingDeleteId]);

  return (
    <FeedModalShell
      title={t('feed.comments.title')}
      closeLabel={t('feed.comments.close')}
      onClose={onClose}
      adaptive
      sheetProps={{
        ...(wide ? {} : swipe.panHandlers),
        testID: 'feed-comments-sheet',
      }}
    >
      <ScrollView
        testID="feed-comments-list"
        style={styles.list}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
        onScroll={swipe.onScroll}
        scrollEventThrottle={16}
      >
        {commentsQuery.isPending && <Text style={styles.status}>{t('feed.comments.loading')}</Text>}

        {loadError && (
          <View style={styles.errorBox}>
            <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>
              {loadError}
            </Text>
            {commentsQuery.error?.retryable && (
              <QuietButton
                label={t('feed.comments.retry')}
                onPress={() => void commentsQuery.refetch()}
              />
            )}
          </View>
        )}

        {!commentsQuery.isPending && !loadError && items.length === 0 && (
          <Text style={styles.status}>{t('feed.comments.empty')}</Text>
        )}

        {items.map((comment) => {
          const isOwn = Boolean(currentUserId && comment.author.id === currentUserId);
          return (
            <View key={comment.id} style={styles.commentCard}>
              <View style={styles.commentMeta}>
                <Text style={styles.commentAuthor}>{authorName(comment.author, t)}</Text>
                <Text style={styles.commentDate}>
                  {formatEventDateTime(comment.created_at, i18n.language)}
                </Text>
              </View>
              <Text selectable style={styles.commentText}>
                {comment.text}
              </Text>
              {isOwn && (
                <View style={styles.commentActions}>
                  <ActionIconButton
                    label={t('feed.comments.delete')}
                    tone="danger"
                    icon={<Trash size={theme.iconSizes.sm} color={theme.colors.state.danger} />}
                    disabled={deleteComment.isPending}
                    onPress={() => setPendingDeleteId(comment.id)}
                  />
                </View>
              )}
            </View>
          );
        })}

        {commentsQuery.hasNextPage && (
          <View style={styles.moreRow}>
            <QuietButton
              label={t('feed.comments.more')}
              busy={commentsQuery.isFetchingNextPage}
              onPress={() => void commentsQuery.fetchNextPage()}
            />
          </View>
        )}
      </ScrollView>

      <View style={styles.composer}>
        <Controller
          control={control}
          name="text"
          render={({ field: { onChange, onBlur, value } }) => (
            <TextInput
              accessibilityLabel={t('feed.comments.label')}
              // The error goes in the hint, so it is read when the field gets the focus.
              accessibilityHint={fieldError}
              placeholder={t('feed.comments.placeholder')}
              placeholderTextColor={theme.colors.text.secondary}
              multiline
              textAlignVertical="top"
              value={value}
              onChangeText={(next) => {
                onChange(next);
                clearErrors('text');
                setSubmitError(undefined);
                deleteComment.reset();
              }}
              onFocus={() => setFocused(true)}
              onBlur={() => {
                setFocused(false);
                onBlur();
              }}
              // Stryker disable next-line ArrayDeclaration,ConditionalExpression,LogicalOperator: purely visual style
              style={[styles.input, (focused || tooLong) && styles.inputFocused]}
            />
          )}
        />

        <View style={styles.composerFooter}>
          <Text
            accessibilityLabel={t('feed.comments.counter', {
              count: length,
              max: COMMENT_MAX_LENGTH,
            })}
            style={styles.counter}
          >
            {`${length}/${COMMENT_MAX_LENGTH}`}
          </Text>
          <GelButton
            label={t('feed.comments.send')}
            busy={createComment.isPending}
            disabled={length === 0 || tooLong}
            onPress={() => void submit()}
          />
        </View>

        {formError && (
          <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>
            {formError}
          </Text>
        )}
      </View>

      {pendingDeleteId !== null && (
        <ConfirmDialog
          visible
          title={t('feed.comments.delete')}
          message={t('feed.comments.confirmDelete')}
          confirmLabel={t('posts.item.delete')}
          cancelLabel={t('posts.form.cancel')}
          busy={deleteComment.isPending}
          onCancel={() => setPendingDeleteId(null)}
          onConfirm={() => {
            deleteComment.mutate(pendingDeleteId);
            setPendingDeleteId(null);
          }}
        />
      )}
    </FeedModalShell>
  );
}

// Purely visual styles, all from theme tokens: left out of mutation testing on purpose.
// Stryker disable all
function createStyles({ colors, radii, spacing, touch, typography }: Theme) {
  return StyleSheet.create({
    list: {
      maxHeight: 360,
    },
    listContent: {
      gap: spacing.sm,
    },
    status: {
      ...typography.body,
      color: colors.text.secondary,
    },
    errorBox: {
      gap: spacing.sm,
      alignItems: 'flex-start',
    },
    error: {
      ...typography.body,
      color: colors.state.danger,
    },
    commentCard: {
      backgroundColor: colors.surface.onGlass,
      borderColor: colors.surface.glassBorder,
      borderWidth: 1,
      borderRadius: radii.md,
      padding: spacing.sm,
      gap: spacing.xs,
    },
    commentMeta: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'baseline',
      gap: spacing.sm,
    },
    commentAuthor: {
      ...typography.bodyStrong,
      color: colors.text.primary,
    },
    commentDate: {
      ...typography.caption,
      color: colors.text.secondary,
    },
    commentText: {
      ...typography.body,
      color: colors.text.primary,
    },
    commentActions: {
      alignItems: 'flex-end',
    },
    moreRow: {
      alignItems: 'center',
      paddingTop: spacing.xs,
    },
    composer: {
      gap: spacing.sm,
      borderTopWidth: 1,
      borderTopColor: colors.surface.glassBorder,
      paddingTop: spacing.sm,
    },
    input: {
      ...typography.body,
      width: '100%',
      minHeight: touch.min * 1.5,
      padding: spacing.sm,
      borderRadius: radii.md,
      color: colors.text.primary,
      backgroundColor: colors.surface.onGlass,
      borderColor: colors.surface.glassBorder,
      borderWidth: 1,
    },
    inputFocused: {
      borderColor: colors.focusRing,
      borderWidth: 2,
    },
    composerFooter: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    counter: {
      ...typography.caption,
      color: colors.text.secondary,
    },
  });
}
// Stryker restore all
