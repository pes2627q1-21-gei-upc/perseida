import { Trash } from 'phosphor-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAnnounceOnIos } from '../../../shared/a11y/useAnnounceOnIos';
import { errorMessage } from '../../../shared/errors';
import { readingMaxWidth, useTheme } from '../../../shared/theme';
import { ActionIconButton, ConfirmDialog, QuietButton } from '../../../shared/ui';
import { authorName } from '../../posts/authorName';
import { mediaUrl } from '../../posts/postImage';
import type { Story } from '../api/stories';
import { formatTimeLeft } from '../formatTimeLeft';
import { useDeleteStory } from '../hooks/useStories';

interface Props {
  eventId: string;
  story: Story;
  /** The photo is from the person of the session: it can be deleted. */
  own: boolean;
  onClose: () => void;
}

/**
 * One 24-hour photo on the whole screen (TG-68, criterion 10): whose it is and how long it has
 * left. Its author can delete it, after a confirmation (criterion 5).
 */
export function StoryViewer({ eventId, story, own, onClose }: Props) {
  const { t } = useTranslation();
  const { colors, iconSizes, spacing, typography } = useTheme();
  const remove = useDeleteStory(eventId);
  const [asking, setAsking] = useState(false);
  // The time left is the one at the moment of opening.
  const [openedAt] = useState(() => Date.now());
  const author = authorName(story.author, t);
  const failure = remove.error
    ? errorMessage(t, remove.error.code, remove.error.retryable)
    : undefined;
  useAnnounceOnIos(failure);

  // Visual only, not mutated. A solid surface: the text keeps its contrast around any photo.
  // Stryker disable all
  const look = {
    screen: [styles.screen, { backgroundColor: colors.surface.glassSolid }],
    column: [styles.column, { maxWidth: readingMaxWidth, gap: spacing.md, padding: spacing.md }],
    row: [styles.row, { gap: spacing.md }],
    name: [typography.title, { color: colors.text.primary }],
    time: [typography.caption, { color: colors.text.secondary }],
    body: [typography.body, { color: colors.text.primary }],
    error: [typography.body, { color: colors.state.danger }],
  };
  // Stryker restore all

  // The dialog closes first: two modals leaving together can leave an iPhone deaf to touches.
  const confirm = () => {
    setAsking(false);
    remove.mutate(story.id, { onSuccess: onClose });
  };

  return (
    <Modal testID="story-viewer" visible animationType="fade" onRequestClose={onClose}>
      {/* The Modal isolates the screen behind: `accessibilityViewIsModal` here would hide the
          confirmation, which is a sibling, from the screen reader. */}
      <SafeAreaView style={look.screen}>
        {/* With large text or in landscape the column scrolls instead of squeezing the photo, so
            the delete button and the error always stay reachable (WCAG 1.4.4 and 1.4.10). */}
        <ScrollView testID="story-viewer-scroll" contentContainerStyle={styles.scroll}>
          <View style={look.column}>
            <View style={look.row}>
              <View style={styles.grow}>
                <Text accessibilityRole="header" style={look.name}>
                  {author}
                </Text>
                <Text style={look.time}>{formatTimeLeft(story.expires_at, openedAt, t)}</Text>
              </View>
              <QuietButton
                label={t('stories.viewer.close')}
                accessibilityLabel={t('stories.viewer.closeLabel')}
                onPress={onClose}
              />
            </View>

            <Image
              accessible
              source={{ uri: mediaUrl(story.image_url) }}
              accessibilityLabel={t('stories.row.photo', { author })}
              resizeMode="contain"
              style={styles.photo}
            />

            {story.status !== 'approved' && (
              <Text style={look.body}>{t('stories.viewer.inReview')}</Text>
            )}

            {failure && (
              <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={look.error}>
                {failure}
              </Text>
            )}

            {own && (
              <View style={styles.end}>
                <ActionIconButton
                  label={t('stories.viewer.delete')}
                  tone="danger"
                  icon={<Trash size={iconSizes.sm} color={colors.state.danger} />}
                  accessibilityHint={t('stories.viewer.deleteHint')}
                  busy={remove.isPending}
                  onPress={() => {
                    remove.reset();
                    setAsking(true);
                  }}
                />
              </View>
            )}
          </View>
        </ScrollView>
      </SafeAreaView>

      <ConfirmDialog
        visible={asking}
        title={t('stories.viewer.confirmTitle')}
        message={t('stories.viewer.confirmDelete')}
        confirmLabel={t('stories.viewer.delete')}
        cancelLabel={t('stories.viewer.cancel')}
        onConfirm={confirm}
        onCancel={() => setAsking(false)}
      />
    </Modal>
  );
}

// Visual styles, not mutated.
// Stryker disable all
const styles = StyleSheet.create({
  screen: { flex: 1 },
  scroll: { flexGrow: 1 },
  column: { flex: 1, width: '100%', alignSelf: 'center' },
  row: { flexDirection: 'row', alignItems: 'center' },
  grow: { flex: 1 },
  end: { flexDirection: 'row', justifyContent: 'flex-end' },
  photo: { flex: 1, width: '100%', minHeight: 240 },
});
