import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, Platform, StyleSheet, Text, View } from 'react-native';

import { type Theme, useTheme } from '../../../shared/theme';
import { FeedModalShell } from './FeedModalShell';

export interface ViewerPhoto {
  uri: string;
  author: string;
}

export interface PhotoViewerModalProps {
  photo: ViewerPhoto | null;
  onClose: () => void;
}

/**
 * Big view of one photo of the event strip (TG-950), with the name of who uploaded it below.
 * Returns null without a photo so no empty Modal mounts (TG-671).
 */
export function PhotoViewerModal({ photo, onClose }: PhotoViewerModalProps) {
  if (photo === null) return null;
  return <PhotoViewerContent photo={photo} onClose={onClose} />;
}

function PhotoViewerContent({ photo, onClose }: { photo: ViewerPhoto; onClose: () => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const styles = createStyles(theme);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <FeedModalShell
      title={t('posts.strip.title')}
      closeLabel={t('stories.viewer.closeLabel')}
      onClose={onClose}
    >
      <View style={styles.body}>
        <Image
          source={{ uri: photo.uri }}
          accessibilityLabel={t('posts.item.photo', { author: photo.author })}
          resizeMode="contain"
          style={styles.photo}
        />
        <Text style={styles.author}>{photo.author}</Text>
      </View>
    </FeedModalShell>
  );
}

// Purely visual styles, all from theme tokens: left out of mutation testing on purpose.
// Stryker disable all
function createStyles({ colors, spacing, typography }: Theme) {
  return StyleSheet.create({
    body: {
      gap: spacing.sm,
    },
    photo: {
      width: '100%',
      aspectRatio: 1,
    },
    author: {
      ...typography.bodyStrong,
      color: colors.text.primary,
    },
  });
}
// Stryker restore all
