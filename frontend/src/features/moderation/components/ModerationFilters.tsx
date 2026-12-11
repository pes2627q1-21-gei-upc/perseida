import { View } from 'react-native';

import type { ModerationContentKind } from '../api/moderationReviews';

interface Props {
  contentType: ModerationContentKind | undefined;
  onContentTypeChange: (contentType: ModerationContentKind | undefined) => void;
}

export function ModerationFilters(_props: Props) {
  return <View />;
}
