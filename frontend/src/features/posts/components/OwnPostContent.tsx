import { NotePencil, Trash } from 'phosphor-react-native';
import { type ComponentRef, type ReactNode, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, type StyleProp, StyleSheet, Text, type TextStyle, View } from 'react-native';

import { moveFocusTo } from '../../../shared/a11y/moveFocusTo';
import { useAnnounceOnIos } from '../../../shared/a11y/useAnnounceOnIos';
import { type AppError, errorMessage } from '../../../shared/errors';
import { useTheme } from '../../../shared/theme';
import { ActionIconButton, GelButton, QuietButton } from '../../../shared/ui';
import { ContentMenu } from '../../reports/components/ContentMenu';
import { PostForm } from './PostForm';

interface Props {
  postId: string;
  /** The text shown, and the one the edit form starts with. */
  text: string;
  textStyle: StyleProp<TextStyle>;
  /**
   * True: the post can be edited or deleted. False: it can be reported. Undefined while the
   * owner is not known: no actions at all.
   */
  own: boolean | undefined;
  canEdit: boolean;
  onUpdate: (text: string) => Promise<unknown>;
  remove: { mutate: () => void; reset: () => void; isPending: boolean; error: AppError | null };
  /** What goes between the text and the actions of the post. */
  children?: ReactNode;
}

type Mode = 'view' | 'edit' | 'confirmDelete';

/**
 * The text of a post with the actions on it, shared by the event sheet and the feed. Own posts
 * are edited in place and deleted after a confirmation in place too, which works the same on
 * phones and on the web; posts of others are reported (TG-80). The parent lays the pieces out
 * with its own `gap`.
 */
export function OwnPostContent({
  postId,
  text,
  textStyle,
  own,
  canEdit,
  onUpdate,
  remove,
  children,
}: Props) {
  const { t } = useTranslation();
  const { colors, iconSizes, spacing, typography } = useTheme();
  const [mode, setMode] = useState<Mode>('view');
  const removeError = remove.error
    ? errorMessage(t, remove.error.code, remove.error.retryable)
    : undefined;
  useAnnounceOnIos(removeError);
  const editRef = useRef<ComponentRef<typeof Pressable>>(null);
  const deleteRef = useRef<ComponentRef<typeof Pressable>>(null);
  const previousMode = useRef<Mode>(mode);

  // The control that had the focus is gone when the mode changes, so on coming back to the view
  // the focus returns to its origin: the pencil (or the bin if there is no pencil any more) after
  // editing, the bin after the confirmation (WCAG 2.4.3). Not on the first paint nor on opening.
  useEffect(() => {
    const before = previousMode.current;
    previousMode.current = mode;
    if (mode !== 'view' || before === 'view') return;
    const node = before === 'edit' ? (editRef.current ?? deleteRef.current) : deleteRef.current;
    if (node) moveFocusTo(node);
  }, [mode]);

  return (
    <>
      {mode === 'edit' ? (
        <PostForm
          mode="edit"
          initialText={text}
          onSubmit={async (newText) => {
            await onUpdate(newText);
            setMode('view');
          }}
          onCancel={() => setMode('view')}
        />
      ) : (
        <Text selectable style={textStyle}>
          {text}
        </Text>
      )}

      {children}

      {own === false && (
        <View style={styles.report}>
          <ContentMenu contentType="post" contentId={postId} />
        </View>
      )}

      {own && mode === 'view' && (
        <View style={[styles.actions, { gap: spacing.md }]}>
          {canEdit && (
            <ActionIconButton
              buttonRef={editRef}
              label={t('posts.item.edit')}
              accessibilityHint={t('posts.item.editHint')}
              icon={<NotePencil size={iconSizes.sm} color={colors.text.primary} />}
              onPress={() => setMode('edit')}
            />
          )}
          <ActionIconButton
            buttonRef={deleteRef}
            label={t('posts.item.delete')}
            accessibilityHint={t('posts.item.deleteHint')}
            tone="danger"
            icon={<Trash size={iconSizes.sm} color={colors.state.danger} />}
            onPress={() => {
              remove.reset();
              setMode('confirmDelete');
            }}
          />
        </View>
      )}

      {mode === 'confirmDelete' && (
        <View style={{ gap: spacing.sm }}>
          {/* An alert: the button that had the focus is gone, so the question is announced. */}
          <Text
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
            style={[typography.bodyStrong, { color: colors.text.primary }]}
          >
            {t('posts.item.confirmDelete')}
          </Text>
          <View style={[styles.actions, { gap: spacing.md }]}>
            <QuietButton label={t('posts.form.cancel')} onPress={() => setMode('view')} />
            <GelButton
              label={t('posts.item.delete')}
              busy={remove.isPending}
              onPress={remove.mutate}
            />
          </View>
        </View>
      )}

      {removeError && (
        <Text
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          // Stryker disable next-line ArrayDeclaration,ObjectLiteral: purely visual
          style={[typography.body, { color: colors.state.danger }]}
        >
          {removeError}
        </Text>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  report: { alignItems: 'flex-end' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end' },
});
