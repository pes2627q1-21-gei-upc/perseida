import { Trash, X } from 'phosphor-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { useAnnounceOnIos } from '../../../shared/a11y/useAnnounceOnIos';
import { errorMessage, isAppError } from '../../../shared/errors';
import { readingMaxWidth, type Theme, useTheme } from '../../../shared/theme';
import { GelButton, GlassPanel, QuietButton } from '../../../shared/ui';
import { formatEventDateTime } from '../../events/formatEvent';
import { authorName } from '../authorName';
import { useCreateComment, useDeleteComment, usePostComments } from '../hooks/useFeed';

export const COMMENT_MAX_LENGTH = 500;

function characterCount(text: string): number {
  return [...text.trim()].length;
}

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

  const [text, setText] = useState('');
  const [focused, setFocused] = useState(false);
  const [submitError, setSubmitError] = useState<string | undefined>(undefined);

  const length = characterCount(text);
  const tooLong = length > COMMENT_MAX_LENGTH;
  const validationError = tooLong ? errorMessage(t, 'COMMENT_TEXT_TOO_LONG', false) : undefined;
  const deleteError = deleteComment.error
    ? errorMessage(t, deleteComment.error.code, deleteComment.error.retryable)
    : undefined;
  const formError = validationError ?? submitError ?? deleteError;
  useAnnounceOnIos(formError);

  const items = commentsQuery.data?.pages.flatMap((page) => page.items) ?? [];
  const loadError = commentsQuery.isError
    ? errorMessage(t, commentsQuery.error.code, commentsQuery.error.retryable)
    : undefined;
  useAnnounceOnIos(loadError);

  const handleSubmit = async () => {
    if (length === 0) {
      setSubmitError(errorMessage(t, 'COMMENT_TEXT_EMPTY', false));
      return;
    }
    if (tooLong) {
      setSubmitError(errorMessage(t, 'COMMENT_TEXT_TOO_LONG', false));
      return;
    }
    setSubmitError(undefined);
    try {
      await createComment.mutateAsync(text);
      setText('');
    } catch (error) {
      setSubmitError(
        isAppError(error)
          ? errorMessage(t, error.code, error.retryable)
          : errorMessage(t, 'GENERIC_FINAL', false),
      );
    }
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <GlassPanel solid>
            <View style={styles.container}>
              <View style={styles.header}>
                <Text accessibilityRole="header" style={styles.title}>
                  {t('feed.comments.title')}
                </Text>
                <QuietButton
                  label={t('feed.comments.close')}
                  icon={<X size={theme.iconSizes.sm} color={theme.colors.text.primary} />}
                  onPress={onClose}
                />
              </View>

              <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
                {commentsQuery.isPending && (
                  <Text style={styles.status}>{t('feed.comments.loading')}</Text>
                )}

                {loadError && (
                  <View style={styles.errorBox}>
                    <Text
                      accessibilityRole="alert"
                      accessibilityLiveRegion="polite"
                      style={styles.error}
                    >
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
                          <QuietButton
                            label={t('feed.comments.delete')}
                            icon={
                              <Trash
                                size={theme.iconSizes.sm}
                                color={theme.colors.text.secondary}
                              />
                            }
                            disabled={deleteComment.isPending}
                            onPress={() => deleteComment.mutate(comment.id)}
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
                <TextInput
                  accessibilityLabel={t('feed.comments.label')}
                  placeholder={t('feed.comments.placeholder')}
                  placeholderTextColor={theme.colors.text.secondary}
                  multiline
                  textAlignVertical="top"
                  value={text}
                  onChangeText={(next) => {
                    setText(next);
                    setSubmitError(undefined);
                  }}
                  onFocus={() => setFocused(true)}
                  onBlur={() => setFocused(false)}
                  // Stryker disable next-line ArrayDeclaration,ConditionalExpression,LogicalOperator: purely visual style
                  style={[styles.input, (focused || tooLong) && styles.inputFocused]}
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
                    onPress={() => void handleSubmit()}
                  />
                </View>

                {formError && (
                  <Text
                    accessibilityRole="alert"
                    accessibilityLiveRegion="polite"
                    style={styles.error}
                  >
                    {formError}
                  </Text>
                )}
              </View>
            </View>
          </GlassPanel>
        </View>
      </View>
    </Modal>
  );
}

// Purely visual styles, all from theme tokens: left out of mutation testing on purpose.
// Stryker disable all
function createStyles({ colors, radii, spacing, touch, typography }: Theme) {
  return StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: colors.surface.scrim,
      justifyContent: 'center',
      alignItems: 'center',
      padding: spacing.md,
    },
    sheet: {
      width: '100%',
      maxWidth: readingMaxWidth,
      maxHeight: '85%',
    },
    container: {
      gap: spacing.md,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    title: {
      ...typography.title,
      color: colors.text.primary,
    },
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
