import { View } from 'react-native';

import type { ModerationReview, ReviewDecision } from '../api/moderationReviews';

interface Props {
  review: ModerationReview;
  wide: boolean;
  busy: boolean;
  onResolve: (reviewId: number, decision: ReviewDecision) => void;
}

export function ModerationRow(_props: Props) {
  return <View />;
}
