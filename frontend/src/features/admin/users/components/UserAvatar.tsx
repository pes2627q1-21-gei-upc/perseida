import { Image, Text, View } from 'react-native';

import { useTheme } from '../../../../shared/theme';
import { userInitials } from '../userInitials';

const AVATAR_SIZE = 40;
// Plain https only, and no credentials in the address: the link comes from a third party
// (ADR-0024), so anything else (http, javascript:, data:) falls back to the initials.
const SAFE_AVATAR = /^https:\/\/[^\s/?#@]+(?:[/?#]\S*)?$/;

interface Props {
  user: { display_name: string | null; email: string; avatar_url: string | null };
}

/**
 * Round picture of the account, or its initials. Decoration next to the name, so screen
 * readers skip it.
 */
export function UserAvatar({ user }: Props) {
  const { colors, typography } = useTheme();
  const url = user.avatar_url?.trim();
  const picture = url && SAFE_AVATAR.test(url) ? url : null;

  return (
    <View
      testID="user-avatar"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: AVATAR_SIZE,
        height: AVATAR_SIZE,
        borderRadius: AVATAR_SIZE / 2,
        overflow: 'hidden',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colors.surface.glassSolid,
        borderWidth: 1,
        borderColor: colors.surface.glassBorder,
      }}
    >
      {picture ? (
        <Image
          testID="user-avatar-image"
          source={{ uri: picture }}
          alt=""
          style={{ width: AVATAR_SIZE, height: AVATAR_SIZE }}
        />
      ) : (
        <Text style={[typography.bodyStrong, { color: colors.text.primary }]}>
          {userInitials(user.display_name, user.email)}
        </Text>
      )}
    </View>
  );
}
