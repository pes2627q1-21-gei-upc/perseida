import { Check } from 'phosphor-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

import { fontFamilies, type Theme, useTheme } from '../../../shared/theme';
import { useMapEvents } from '../../events/hooks/useEvents';
import { newClientId } from '../../offline/sendOrQueue';
import { useCreateFeedPost } from '../hooks/useFeed';
import { FeedModalShell } from './FeedModalShell';
import { PostForm } from './PostForm';

/** Share of the window height the scrollable body may take so the modal fits on screen. */
const CONTENT_MAX_HEIGHT_RATIO = 0.7;

export interface NewPostModalProps {
  visible: boolean;
  onClose: () => void;
  onCreated?: () => void;
}

/**
 * Modal for composing a new post in the general feed, with an optional astronomical event link
 * (TG-860). Returns null when not visible so no empty Modal mounts (TG-671).
 */
export function NewPostModal({ visible, onClose, onCreated }: NewPostModalProps) {
  if (!visible) return null;
  return <NewPostModalContent onClose={onClose} onCreated={onCreated} />;
}

interface ContentProps {
  onClose: () => void;
  onCreated?: () => void;
}

function NewPostModalContent({ onClose, onCreated }: ContentProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { height } = useWindowDimensions();
  const styles = createStyles(theme);

  const [selectedEventId, setSelectedEventId] = useState<string | undefined>(undefined);
  const [clientId] = useState(newClientId);
  const eventsQuery = useMapEvents();
  const createPost = useCreateFeedPost();

  const events = eventsQuery.data?.all ?? [];

  return (
    <FeedModalShell
      title={t('feed.compose.title')}
      closeLabel={t('feed.compose.close')}
      onClose={onClose}
    >
      <ScrollView
        // Stryker disable next-line MethodExpression: rounding pixel height is purely visual
        style={{ maxHeight: Math.round(height * CONTENT_MAX_HEIGHT_RATIO) }}
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.eventSection}>
          <Text style={styles.sectionLabel}>{t('feed.compose.eventLabel')}</Text>
          <View style={styles.chips}>
            <EventOptionChip
              label={t('feed.compose.noEvent')}
              selected={selectedEventId === undefined}
              onPress={() => setSelectedEventId(undefined)}
              styles={styles}
              theme={theme}
            />
            {events.map((event) => (
              <EventOptionChip
                key={event.id}
                label={event.title}
                selected={selectedEventId === event.id}
                onPress={() => setSelectedEventId(event.id)}
                styles={styles}
                theme={theme}
              />
            ))}
          </View>
        </View>

        <PostForm
          mode="create"
          onSubmit={async (text, image) => {
            await createPost.mutateAsync({ text, eventId: selectedEventId, image, clientId });
            onCreated?.();
            onClose();
          }}
        />
      </ScrollView>
    </FeedModalShell>
  );
}

interface EventOptionChipProps {
  label: string;
  selected: boolean;
  onPress: () => void;
  styles: ReturnType<typeof createStyles>;
  theme: Theme;
}

function EventOptionChip({ label, selected, onPress, styles, theme }: EventOptionChipProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      aria-pressed={selected}
      // react-native-web only reads aria-pressed; phones only accessibilityState (TG-666).
      accessibilityState={Platform.OS === 'web' ? undefined : { selected }}
      onPress={onPress}
      // Stryker disable all: purely visual selected/pressed style
      style={({ pressed }) => [
        styles.chip,
        selected && styles.chipSelected,
        pressed && styles.chipPressed,
      ]}
      // Stryker restore all
    >
      {selected && (
        <Check size={theme.iconSizes.sm} weight="bold" color={theme.colors.brand} aria-hidden />
      )}
      {/* Stryker disable next-line ArrayDeclaration,ConditionalExpression,LogicalOperator: purely visual style */}
      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{label}</Text>
    </Pressable>
  );
}

// Purely visual styles, all from theme tokens: left out of mutation testing on purpose.
// Stryker disable all
function createStyles({ colors, radii, spacing, touch, typography }: Theme) {
  return StyleSheet.create({
    body: {
      gap: spacing.md,
    },
    eventSection: {
      gap: spacing.xs,
    },
    sectionLabel: {
      ...typography.bodyStrong,
      color: colors.text.primary,
    },
    chips: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.xs,
    },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      minHeight: touch.min,
      paddingHorizontal: spacing.md,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: colors.surface.glassBorder,
      backgroundColor: colors.surface.onGlass,
    },
    chipSelected: {
      borderColor: colors.brand,
      borderWidth: 1.5,
    },
    chipPressed: {
      opacity: 0.85,
    },
    chipText: {
      ...typography.caption,
      color: colors.text.primary,
    },
    chipTextSelected: {
      fontFamily: fontFamilies.sansSemiBold,
      color: colors.brand,
    },
  });
}
// Stryker restore all
