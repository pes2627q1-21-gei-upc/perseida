import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';

import { useAnnounceOnIos } from '../../../shared/a11y/useAnnounceOnIos';
import { errorMessage } from '../../../shared/errors';
import { type Theme, useTheme } from '../../../shared/theme';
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
  const styles = createStyles(useTheme());
  const vote = useVotePhoto(eventId);
  const errorText = vote.error ? errorMessage(t, vote.error.code, vote.error.retryable) : undefined;
  useAnnounceOnIos(errorText);

  return (
    <View style={styles.column}>
      <View style={styles.row}>
        {!own && (
          <GelChip
            label={t('posts.vote.label')}
            selected={post.voted_by_me}
            disabled={vote.isPending}
            onPress={() => vote.mutate(post.voted_by_me ? null : post.id)}
            testID={`photo-vote-${post.id}`}
          />
        )}
        <Text style={styles.count}>{t('posts.vote.count', { count: post.votes_count })}</Text>
      </View>
      {errorText && (
        <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>
          {errorText}
        </Text>
      )}
    </View>
  );
}

// Purely visual styles, all from theme tokens: left out of mutation testing on purpose
// (convencions/testing.md, «Mutation testing»).
// Stryker disable all
function createStyles({ colors, spacing, typography }: Theme) {
  return StyleSheet.create({
    column: { gap: spacing.xs },
    row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
    count: { ...typography.caption, color: colors.text.secondary },
    error: { ...typography.body, color: colors.state.danger },
  });
}
// Stryker restore all
