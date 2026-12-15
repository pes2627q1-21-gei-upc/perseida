import { Plus } from 'phosphor-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Image, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useAnnounceOnIos } from '../../../shared/a11y/useAnnounceOnIos';
import { errorMessage } from '../../../shared/errors';
import { useTheme } from '../../../shared/theme';
import { QuietButton } from '../../../shared/ui';
import { useCurrentUser } from '../../auth/hooks/useCurrentUser';
import { authorName } from '../../posts/authorName';
import { mediaUrl, pickPostImage } from '../../posts/postImage';
import type { Story } from '../api/stories';
import { useSeenStories } from '../hooks/useSeenStories';
import { useCreateStory, useEventStories } from '../hooks/useStories';
import { BUBBLE_SIZE, StoryBubble } from './StoryBubble';
import { StoryViewer } from './StoryViewer';

/**
 * The 24-hour photos of an event (TG-68, criterion 10): a row of bubbles, newest first, after
 * the one that adds a photo. A ring marks the ones not opened on this device. The author also
 * gets the photos still being reviewed.
 */
export function EventStories({ eventId }: { eventId: string }) {
  const { t } = useTranslation();
  const { colors, iconSizes, spacing, typography } = useTheme();
  const stories = useEventStories(eventId);
  const create = useCreateStory(eventId);
  const me = useCurrentUser();
  const { seen, markSeen } = useSeenStories(me.data?.id);
  const [tooLarge, setTooLarge] = useState(false);
  // The photo itself, not its id: it stays open if the list drops it, so that the viewer can
  // say why it could not be deleted.
  const [open, setOpen] = useState<Story>();

  const empty = stories.data?.length === 0 ? t('stories.row.empty') : undefined;
  const sent = create.isSuccess ? t('stories.row.sent') : undefined;
  useAnnounceOnIos(empty);
  useAnnounceOnIos(sent);

  const addPhoto = async () => {
    setTooLarge(false);
    create.reset();
    const picked = await pickPostImage();
    if (picked.kind === 'picked') create.mutate(picked.image);
    else if (picked.kind === 'tooLarge') setTooLarge(true);
  };

  const failure = tooLarge ? { code: 'IMAGE_TOO_LARGE', retryable: false } : create.error;
  const failureText = failure ? errorMessage(t, failure.code, failure.retryable) : undefined;
  const listError = stories.error
    ? errorMessage(t, stories.error.code, stories.error.retryable)
    : undefined;
  // `alert` alone is not read out by iOS.
  useAnnounceOnIos(failureText);
  useAnnounceOnIos(listError);
  const textStyle = [typography.body, { color: colors.text.primary }];

  const bubble = (story: Story) => {
    const author = authorName(story.author, t);
    const reviewing = story.status !== 'approved';
    const unseen = seen !== undefined && !seen.has(story.id);
    let label = t('stories.row.photo', { author });
    if (reviewing) label = t('stories.row.photoInReview', { label });
    if (unseen) label = t('stories.row.photoUnseen', { label });
    return (
      <StoryBubble
        key={story.id}
        caption={reviewing ? t('stories.row.inReview') : author}
        accessibilityLabel={label}
        ring={unseen}
        ringTestID={`story-ring-${story.id}`}
        onPress={() => {
          setOpen(story);
          void markSeen(story.id);
        }}
      >
        <Image
          testID={`story-image-${story.id}`}
          source={{ uri: mediaUrl(story.image_url) }}
          style={styles.photo}
        />
      </StoryBubble>
    );
  };

  return (
    <View style={{ gap: spacing.sm }}>
      <Text accessibilityRole="header" style={[typography.title, { color: colors.text.primary }]}>
        {t('stories.row.title')}
      </Text>

      <ScrollView
        horizontal
        // Room for the ring of keyboard focus, which the scroll view would clip.
        contentContainerStyle={{ gap: spacing.sm, padding: spacing.xs }}
      >
        <StoryBubble
          caption={t('stories.row.add')}
          accessibilityLabel={t('stories.row.addLabel')}
          busy={create.isPending}
          onPress={() => void addPhoto()}
        >
          {create.isPending ? (
            <ActivityIndicator color={colors.text.primary} />
          ) : (
            <Plus size={iconSizes.lg} color={colors.text.primary} weight="bold" />
          )}
        </StoryBubble>
        {stories.data?.map(bubble)}
      </ScrollView>

      {stories.isPending && (
        <ActivityIndicator
          color={colors.text.primary}
          accessibilityLabel={t('stories.row.loading')}
        />
      )}

      {stories.isError && (
        <View style={{ gap: spacing.sm }}>
          <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={textStyle}>
            {listError}
          </Text>
          {stories.error.retryable && (
            <QuietButton
              label={t('stories.row.retry')}
              accessibilityHint={t('stories.row.retryHint')}
              onPress={() => void stories.refetch()}
            />
          )}
        </View>
      )}

      {empty && (
        <Text accessibilityLiveRegion="polite" style={textStyle}>
          {empty}
        </Text>
      )}

      {sent && (
        <Text accessibilityLiveRegion="polite" style={textStyle}>
          {sent}
        </Text>
      )}

      {failureText && (
        <Text
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          style={[typography.body, { color: colors.state.danger }]}
        >
          {failureText}
        </Text>
      )}

      {open && (
        <StoryViewer
          eventId={eventId}
          story={open}
          own={me.data?.id === open.author.id}
          onClose={() => setOpen(undefined)}
        />
      )}
    </View>
  );
}

// Visual styles, not mutated.
// Stryker disable all
const styles = StyleSheet.create({
  photo: { width: BUBBLE_SIZE, height: BUBBLE_SIZE },
});
