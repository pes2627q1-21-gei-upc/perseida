import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { errorMessage } from '../../../shared/errors';
import { useTheme } from '../../../shared/theme';
import { GelChip } from '../../../shared/ui';
import type { Post } from '../api/posts';
import { useVotePhoto } from '../hooks/usePhotoVotes';

interface Props {
  eventId: string;
  post: Post;
  /** The photo is of the session owner: its votes show, but it cannot be voted. */
  own: boolean;
}

/**
 * The votes of a photo for the best of the event (TG-67) and, on someone else's, the chip to
 * vote it or withdraw the vote. The chip is announced as checked when the vote is mine.
 */
export function PhotoVote({ eventId, post, own }: Props) {
  const { t } = useTranslation();
  const { colors, spacing, typography } = useTheme();
  const vote = useVotePhoto(eventId);

  return (
    <View style={{ gap: spacing.xs }}>
      <View
        style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm }}
      >
        {!own && (
          <GelChip
            label={t('posts.vote.label')}
            selected={post.voted_by_me}
            disabled={vote.isPending}
            onPress={() => vote.mutate(post.voted_by_me ? null : post.id)}
            testID={`photo-vote-${post.id}`}
          />
        )}
        <Text style={[typography.caption, { color: colors.text.secondary }]}>
          {t('posts.vote.count', { count: post.votes_count })}
        </Text>
      </View>
      {vote.error && (
        <Text accessibilityRole="alert" style={[typography.body, { color: colors.state.danger }]}>
          {errorMessage(t, vote.error.code, vote.error.retryable)}
        </Text>
      )}
    </View>
  );
}
