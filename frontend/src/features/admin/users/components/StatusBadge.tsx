import { CheckCircle, PauseCircle, Prohibit } from 'phosphor-react-native';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { useTheme } from '../../../../shared/theme';
import type { AdminUserStatus } from '../../api/adminUsers';

const ICONS = { active: CheckCircle, suspended: PauseCircle, banned: Prohibit } as const;

/**
 * State of an account as a soft gel chip: icon, text and a light tint of the state colour. The
 * state is never told by colour alone (WCAG 1.4.1); the text keeps the primary colour of the
 * theme so it reads on any tint.
 */
export function StatusBadge({ status }: { status: AdminUserStatus }) {
  const { t } = useTranslation();
  const { colors, spacing, radii, typography, iconSizes } = useTheme();
  const tone = {
    active: colors.state.success,
    suspended: colors.state.warning,
    banned: colors.state.danger,
  }[status];
  const Icon = ICONS[status];

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'flex-start',
        gap: spacing.xs,
        paddingVertical: spacing.xs,
        paddingHorizontal: spacing.sm,
        borderRadius: radii.pill,
        borderWidth: 1,
        borderColor: tone,
        backgroundColor: `${tone}26`,
        boxShadow: `0 2px 8px ${tone}40`,
      }}
    >
      <View
        testID="status-badge-icon"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Icon size={iconSizes.sm} color={tone} weight="fill" />
      </View>
      <Text style={[typography.bodyStrong, { color: colors.text.primary }]}>
        {t(`admin.users.status.${status}`)}
      </Text>
    </View>
  );
}
