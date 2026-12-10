import { useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';

import { safeHttpsUrl } from '../security/safeUrl';
import { useTheme } from '../theme';
import { initialOf } from './initialOf';

/** The letter takes this share of the side of the circle. */
const LETTER_RATIO = 0.45;

interface Props {
  /** Link of the picture; only a plain https one is shown (ADR-0024). */
  uri?: string | null;
  /** Name of the user: its initial is shown when there is no usable picture. */
  name: string;
  /** Side of the circle, in dp. */
  size: number;
  testID?: string;
}

/**
 * Round avatar of a user: the picture if it is a plain https link, otherwise the initial of the
 * name. Decorative for screen readers: the name is always written next to it (WCAG 1.1.1).
 */
export function Avatar({ uri, name, size, testID }: Props) {
  const { colors, radii, typography } = useTheme();
  const [failed, setFailed] = useState(false);
  const letterSize = Math.round(size * LETTER_RATIO);
  const picture = failed ? null : safeHttpsUrl(uri);

  return (
    <View
      testID={testID}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.circle,
        {
          width: size,
          height: size,
          borderRadius: radii.pill,
          borderColor: colors.surface.glassBorder,
          backgroundColor: colors.surface.glassSolid,
        },
      ]}
    >
      {picture ? (
        <Image
          testID={testID ? `${testID}-image` : undefined}
          source={{ uri: picture }}
          onError={() => setFailed(true)}
          style={styles.image}
        />
      ) : (
        <Text
          style={[
            typography.title,
            // The letter grows with the circle, not with the fixed title size.
            { fontSize: letterSize, lineHeight: letterSize * 1.2, color: colors.brand },
          ]}
        >
          {initialOf(name)}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  circle: { alignItems: 'center', justifyContent: 'center', borderWidth: 2, overflow: 'hidden' },
  image: { width: '100%', height: '100%' },
});
