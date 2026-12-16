import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { useTheme } from '../../../../shared/theme';
import type { AdminUser } from '../../api/adminUsers';
import { formatMemberSince } from '../formatMemberSince';

/**
 * Why, when and by whom an account was suspended. The reason is typed by an administrator, so
 * it is shown as plain text (ADR-0024). The name only shows when the server also sent who:
 * otherwise «per un administrador»; the id of the administrator is never shown.
 */
export function SuspensionDetail({
  suspension,
}: {
  suspension: NonNullable<AdminUser['suspension']>;
}) {
  const { t, i18n } = useTranslation();
  const { colors, typography, spacing } = useTheme();
  const name = suspension.by && suspension.by_display_name;
  const on = t('admin.users.suspension.on', {
    date: formatMemberSince(suspension.at, i18n.language),
  });
  const by = name ? t('admin.users.suspension.by', { name }) : t('admin.users.suspension.byAdmin');

  return (
    <View style={{ gap: spacing.xs }}>
      <Text style={[typography.body, { color: colors.text.primary }]}>
        {t('admin.users.suspension.reason', { reason: suspension.reason })}
      </Text>
      <Text style={[typography.body, { color: colors.text.secondary }]}>{`${on} ${by}`}</Text>
    </View>
  );
}
