import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, type ImageLoadEvent, Platform, StyleSheet, Text, View } from 'react-native';

import e2eImage from '../../../../assets/icon.png';
import { safeHttpsUrl } from '../../../shared/security/safeUrl';
import { useTheme } from '../../../shared/theme';
import type { Apod } from '../api/getApodToday';
import { ApodVideo } from './ApodVideo';

/** Frame used until the image reports its real size. */
const PLACEHOLDER_ASPECT_RATIO = 4 / 3;
const VIDEO_ASPECT_RATIO = 16 / 9;

interface Props {
  apod: Apod;
}

/** APOD media (TG-119): the image at its real proportions, or the video in an embedded player. */
export function ApodMedia({ apod }: Props) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [imageAspectRatio, setImageAspectRatio] = useState(PLACEHOLDER_ASPECT_RATIO);
  const [failed, setFailed] = useState(false);
  // The URL comes from the API: it is only loaded if it is plain https.
  const mediaUrl = safeHttpsUrl(apod.url);
  const isE2EImage =
    Platform.OS !== 'web' &&
    process.env.EXPO_PUBLIC_E2E_BUILD === 'true' &&
    apod.media_type === 'image' &&
    mediaUrl === 'https://127.0.0.1/e2e-apod.jpg';

  const frame = {
    width: '100%',
    borderRadius: theme.radii.lg,
    borderWidth: 1,
    borderColor: theme.colors.surface.glassBorder,
    backgroundColor: theme.colors.surface.glass,
    overflow: 'hidden',
  } as const;

  if (failed || !mediaUrl) {
    // The API answered but the remote media did not load: the title and text stay readable.
    return (
      <View
        style={[
          frame,
          styles.center,
          { aspectRatio: PLACEHOLDER_ASPECT_RATIO, padding: theme.spacing.md },
        ]}
      >
        <Text
          accessibilityLiveRegion="polite"
          style={[theme.typography.body, { color: theme.colors.text.primary }]}
        >
          {t('apod.mediaError')}
        </Text>
      </View>
    );
  }

  if (apod.media_type === 'video') {
    // The wrapper is not `accessible`: grouping it would hide the player controls from screen readers.
    return (
      <View style={[frame, { aspectRatio: VIDEO_ASPECT_RATIO }]}>
        <ApodVideo
          url={mediaUrl}
          label={`${t('apod.videoLabel')}: ${apod.title}`}
          onError={() => setFailed(true)}
        />
      </View>
    );
  }

  const applySize = (width: number, height: number) => {
    if (width > 0 && height > 0) setImageAspectRatio(width / height);
  };

  const onLoad = ({ nativeEvent }: ImageLoadEvent) => {
    if (nativeEvent.source) {
      applySize(nativeEvent.source.width, nativeEvent.source.height);
      return;
    }
    // react-native-web does not fill `source` in the load event: ask for the size instead.
    // If it fails the frame keeps the placeholder; the image itself did load.
    if (!isE2EImage) Image.getSize(mediaUrl, applySize, () => {});
  };

  return (
    <Image
      testID="apod-image"
      accessible
      accessibilityRole="image"
      source={isE2EImage ? e2eImage : { uri: mediaUrl }}
      accessibilityLabel={`${t('apod.imageLabel')}: ${apod.title}`}
      resizeMode="contain"
      onLoad={onLoad}
      onError={() => setFailed(true)}
      style={[frame, { aspectRatio: imageAspectRatio }]}
    />
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
});
