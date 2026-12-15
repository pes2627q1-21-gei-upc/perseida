import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, ScrollView, Text, View } from 'react-native';

import { useTheme } from '../../../shared/theme';
import { useCurrentUser } from '../../auth/hooks/useCurrentUser';
import { authorName } from '../../posts/authorName';
import { mediaUrl } from '../../posts/postImage';
import type { Story } from '../api/stories';
import { useSeenStories } from '../hooks/useSeenStories';
import { useFeedStories } from '../hooks/useStories';
import { BUBBLE_SIZE, StoryBubble } from './StoryBubble';
import { StoryViewer } from './StoryViewer';

interface OpenStory {
  eventId: string;
  story: Story;
}

/** Active event stories in a horizontally browsable tray above the community posts (TG-948). */
export function FeedStories() {
  const { t } = useTranslation();
  const stories = useFeedStories();

  if (stories.length === 0) return null;

  return <ActiveStoryTray stories={stories} title={t('stories.row.title')} />;
}

function ActiveStoryTray({ stories, title }: { stories: OpenStory[]; title: string }) {
  const { t } = useTranslation();
  const { colors, spacing, typography } = useTheme();
  const me = useCurrentUser();
  const { seen, markSeen } = useSeenStories(me.data?.id);
  const [open, setOpen] = useState<OpenStory>();

  return (
    <View style={{ width: '100%', gap: spacing.sm }}>
      <Text accessibilityRole="header" style={[typography.title, { color: colors.text.primary }]}>
        {title}
      </Text>

      <ScrollView
        testID="feed-stories-scroll"
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ width: '100%' }}
        contentContainerStyle={{ gap: spacing.sm, padding: spacing.xs }}
      >
        {stories.map(({ eventId, story }) => {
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
                setOpen({ eventId, story });
                void markSeen(story.id);
              }}
            >
              <Image
                testID={`story-image-${story.id}`}
                source={{ uri: mediaUrl(story.image_url) }}
                style={{ width: BUBBLE_SIZE, height: BUBBLE_SIZE }}
              />
            </StoryBubble>
          );
        })}
      </ScrollView>

      {open && (
        <StoryViewer
          eventId={open.eventId}
          story={open.story}
          own={me.data?.id === open.story.author.id}
          onClose={() => setOpen(undefined)}
        />
      )}
    </View>
  );
}
