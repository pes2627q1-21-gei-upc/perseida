import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../../../shared/theme';
import { GelButton, QuietButton } from '../../../shared/ui';
import type { Outing } from '../api/outings';
import { formatCoordinate, formatDateTime } from '../formatOuting';
import { useEventTitle } from '../hooks/useEventTitle';
import { UserName } from '../../profile/components/UserName';

interface Props {
  outing: Outing;
  /** Only the author can change the outing: nobody else gets the buttons. */
  isAuthor: boolean;
  onEdit: () => void;
  onDelete: () => void;
  /**
   * Taking part in the outing (TG-668): without it the buttons are left out. Who is in decides
   * which ones show; the author is always in and never gets the one to leave.
   */
  membership?: {
    /** A join or a leave is on its way. */
    busy: boolean;
    onJoin: () => void;
    onLeave: () => void;
    onOpenChat: () => void;
  };
}

function DetailRow({
  label,
  value,
  userId,
}: {
  label: string;
  value: string;
  /** The value is the name of this user: it links to their profile (TG-669). */
  userId?: string;
}) {
  const { colors, spacing, typography } = useTheme();
  return (
    <View style={{ gap: spacing.xs }}>
      <Text style={[typography.caption, { color: colors.text.secondary }]}>{label}</Text>
      <View style={styles.value}>
        <UserName
          userId={userId}
          name={value}
          textStyle={[typography.body, { color: colors.text.primary }]}
        />
      </View>
    </View>
  );
}

/** One outing in full (TG-629): when, where, who organises it and, for the author, the buttons. */
export function OutingDetail({ outing, isAuthor, onEdit, onDelete, membership }: Props) {
  const { t, i18n } = useTranslation();
  const { colors, spacing, typography } = useTheme();
  const { latitude, longitude } = outing.location;
  const eventTitle = useEventTitle(outing.event_id);

  return (
    <View style={{ gap: spacing.md }}>
      <Text
        accessibilityRole="header"
        style={[typography.headline, { color: colors.text.primary }]}
      >
        {outing.title}
      </Text>
      {outing.description ? (
        <Text testID="outing-description" style={[typography.body, { color: colors.text.primary }]}>
          {outing.description}
        </Text>
      ) : null}
      <DetailRow
        label={t('outings.detail.start')}
        value={formatDateTime(outing.starts_at, i18n.language)}
      />
      <DetailRow
        label={t('outings.detail.end')}
        value={formatDateTime(outing.ends_at, i18n.language)}
      />
      {outing.place ? (
        <DetailRow
          label={t('outings.detail.place')}
          value={[outing.place.name, outing.place.address].filter(Boolean).join(', ')}
        />
      ) : null}
      <DetailRow
        label={t('outings.detail.where')}
        value={`${formatCoordinate(latitude, i18n.language)} · ${formatCoordinate(longitude, i18n.language)}`}
      />
      {outing.event_id ? (
        <DetailRow
          label={t('outings.detail.event')}
          value={eventTitle ?? t('outings.form.linkedEvent')}
        />
      ) : null}
      <DetailRow
        label={t('outings.detail.author')}
        value={outing.author.display_name ?? t('outings.detail.unknownAuthor')}
        // My own name is plain text: there is no one else's profile to visit.
        userId={isAuthor ? undefined : outing.author.id}
      />
      {membership ? (
        <View style={[styles.actions, { gap: spacing.sm }]}>
          {outing.is_participant ? (
            <>
              {!isAuthor ? (
                <QuietButton
                  label={t('outings.detail.leave')}
                  onPress={membership.onLeave}
                  busy={membership.busy}
                />
              ) : null}
              <GelButton label={t('outings.detail.chat')} onPress={membership.onOpenChat} />
            </>
          ) : (
            <GelButton
              label={t('outings.detail.join')}
              onPress={membership.onJoin}
              busy={membership.busy}
            />
          )}
        </View>
      ) : null}
      {isAuthor ? (
        <View style={[styles.actions, { gap: spacing.sm }]}>
          <QuietButton label={t('outings.detail.delete')} onPress={onDelete} />
          <GelButton label={t('outings.detail.edit')} onPress={onEdit} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  value: { alignItems: 'flex-start' },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap' },
});
