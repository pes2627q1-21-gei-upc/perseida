import { Check, X } from 'phosphor-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { readingMaxWidth, type Theme, useTheme } from '../../../shared/theme';
import { GlassPanel, QuietButton } from '../../../shared/ui';
import { useMapEvents } from '../../events/hooks/useEvents';
import { useCreateFeedPost } from '../hooks/useFeed';
import { PostForm } from './PostForm';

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
  const styles = createStyles(theme);

  const [selectedEventId, setSelectedEventId] = useState<string | undefined>(undefined);
  const eventsQuery = useMapEvents();
  const createPost = useCreateFeedPost();

  const events = eventsQuery.data?.all ?? [];

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <GlassPanel solid>
            <ScrollView contentContainerStyle={styles.container}>
              <View style={styles.header}>
                <Text accessibilityRole="header" style={styles.title}>
                  {t('feed.compose.title')}
                </Text>
                <QuietButton
                  label={t('feed.compose.close')}
                  icon={<X size={theme.iconSizes.sm} color={theme.colors.text.primary} />}
                  onPress={onClose}
                />
              </View>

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
                  await createPost.mutateAsync({ text, eventId: selectedEventId, image });
                  onCreated?.();
                  onClose();
                }}
              />
            </ScrollView>
          </GlassPanel>
        </View>
      </View>
    </Modal>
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
      accessibilityState={{ selected }}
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
    backdrop: {
      flex: 1,
      backgroundColor: colors.surface.scrim,
      justifyContent: 'center',
      alignItems: 'center',
      padding: spacing.md,
    },
    sheet: {
      width: '100%',
      maxWidth: readingMaxWidth,
      maxHeight: '90%',
    },
    container: {
      gap: spacing.md,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    title: {
      ...typography.title,
      color: colors.text.primary,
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
      color: colors.brand,
      fontWeight: '600',
    },
  });
}
// Stryker restore all
