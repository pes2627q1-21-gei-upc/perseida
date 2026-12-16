import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { type Theme, useTheme } from '../../../shared/theme';
import { useMapEvents } from '../../events/hooks/useEvents';
import { newClientId } from '../../offline/sendOrQueue';
import { useCreateFeedPost } from '../hooks/useFeed';
import { EventSelect } from './EventSelect';
import { FeedModalShell } from './FeedModalShell';
import { PostForm } from './PostForm';

/** Share of the window height the scrollable body may take so the modal fits on screen. */
const CONTENT_MAX_HEIGHT_RATIO = 0.7;

export interface NewPostModalProps {
  visible: boolean;
  onClose: () => void;
  onCreated?: () => void;
  /** Event chosen when it opens (TG-950); the person can still change or remove it. */
  eventId?: string;
}

/**
 * Modal for composing a new post in the general feed, with an optional astronomical event link
 * (TG-860). Returns null when not visible so no empty Modal mounts (TG-671).
 */
export function NewPostModal({ visible, onClose, onCreated, eventId }: NewPostModalProps) {
  if (!visible) return null;
  return <NewPostModalContent onClose={onClose} onCreated={onCreated} eventId={eventId} />;
}

interface ContentProps {
  onClose: () => void;
  onCreated?: () => void;
  eventId?: string;
}

function NewPostModalContent({ onClose, onCreated, eventId }: ContentProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { height } = useWindowDimensions();
  const styles = createStyles(theme);

  const [selectedEventId, setSelectedEventId] = useState<string | undefined>(eventId);
  const [clientId] = useState(newClientId);
  const eventsQuery = useMapEvents();
  const createPost = useCreateFeedPost();

  const events = eventsQuery.data?.all ?? [];

  return (
    <FeedModalShell
      title={t('feed.compose.title')}
      closeLabel={t('feed.compose.close')}
      closeButton={false}
      onClose={onClose}
    >
      <ScrollView
        // The scroll area reaches the panel edge (negative margin = the panel padding) and the body
        // pads itself again: fields stay aligned with the title and the button glow is not clipped.
        // Stryker disable next-line MethodExpression,ObjectLiteral: pixel sizes are purely visual
        style={{
          maxHeight: Math.round(height * CONTENT_MAX_HEIGHT_RATIO),
          marginHorizontal: -theme.spacing.md,
        }}
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
      >
        <PostForm
          mode="create"
          onCancel={onClose}
          onSubmit={async (text, image) => {
            await createPost.mutateAsync({ text, eventId: selectedEventId, image, clientId });
            onCreated?.();
            onClose();
          }}
        >
          <View style={styles.eventSection}>
            <Text style={styles.sectionLabel}>{t('feed.compose.eventLabel')}</Text>
            <EventSelect value={selectedEventId} onChange={setSelectedEventId} events={events} />
          </View>
        </PostForm>
      </ScrollView>
    </FeedModalShell>
  );
}

// Purely visual styles, all from theme tokens: left out of mutation testing on purpose.
// Stryker disable all
function createStyles({ colors, spacing, typography }: Theme) {
  return StyleSheet.create({
    body: {
      gap: spacing.md,
      // Room for the glow of the gel button (0 8px 20px): the ScrollView clips it square.
      paddingHorizontal: spacing.md,
      paddingBottom: spacing.lg,
    },
    eventSection: {
      gap: spacing.xs,
      marginTop: spacing.lg,
      marginBottom: spacing.lg,
    },
    sectionLabel: {
      ...typography.bodyStrong,
      color: colors.text.primary,
    },
  });
}
// Stryker restore all
