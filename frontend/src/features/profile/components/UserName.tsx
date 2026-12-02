import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, type StyleProp, Text, type TextStyle } from 'react-native';

import { useTheme } from '../../../shared/theme';

interface Props {
  /** The user the name belongs to. Without it the name is plain text (mine, or an unknown author). */
  userId?: string;
  name: string;
  /** Typography and colour of the place where the name is shown; the link only underlines it. */
  textStyle?: StyleProp<TextStyle>;
  testID?: string;
}

/**
 * The name of a user in a chat, a post or an outing (TG-669): a link to their public profile.
 * Underlined, so it is not told apart by colour alone (WCAG 1.4.1), and with a target of at
 * least 24 px (WCAG 2.5.8) that grows with `hitSlop` to the touch minimum.
 */
export function UserName({ userId, name, textStyle, testID }: Props) {
  const { t } = useTranslation();
  const router = useRouter();
  const { iconSizes, touch } = useTheme();

  if (userId === undefined) return <Text style={textStyle}>{name}</Text>;

  return (
    <Pressable
      testID={testID}
      accessibilityRole="link"
      accessibilityLabel={name}
      accessibilityHint={t('profile.public.linkHint', { name })}
      // The target is 24 px tall in the line; the slop takes the tappable area to touch.min (44-48).
      hitSlop={(touch.min - iconSizes.md) / 2}
      onPress={() => router.push({ pathname: '/users/[id]', params: { id: userId } })}
      // iconSizes.md is 24: the minimum target of WCAG 2.5.8.
      style={{ minHeight: iconSizes.md, minWidth: iconSizes.md, justifyContent: 'center' }}
    >
      <Text style={[textStyle, { textDecorationLine: 'underline' }]}>{name}</Text>
    </Pressable>
  );
}
