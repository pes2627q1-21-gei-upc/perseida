import { useTranslation } from 'react-i18next';
import { Image } from 'react-native';

import { authorName } from '../../posts/authorName';
import { mediaUrl } from '../../posts/postImage';
import type { Story } from '../api/stories';
import { BUBBLE_SIZE, StoryBubble } from './StoryBubble';

interface Props {
  story: Story;
  seen: Set<string> | undefined;
  markSeen: (storyId: string) => Promise<void>;
  onOpen: (story: Story) => void;
}

/** Shared event and feed rendering for a photo bubble, including its accessible status. */
export function StoryPhotoBubble({ story, seen, markSeen, onOpen }: Props) {
  const { t } = useTranslation();
  const author = authorName(story.author, t);
  const reviewing = story.status !== 'approved';
  const unseen = seen !== undefined && !seen.has(story.id);
  let label = t('stories.row.photo', { author });
  if (reviewing) label = t('stories.row.photoInReview', { label });
  if (unseen) label = t('stories.row.photoUnseen', { label });

  return (
    <StoryBubble
      caption={reviewing ? t('stories.row.inReview') : author}
      accessibilityLabel={label}
      ring={unseen}
      ringTestID={`story-ring-${story.id}`}
      onPress={() => {
        onOpen(story);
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
}
