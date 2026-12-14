import { Chats, NotePencil, SignOut, Trash } from 'phosphor-react-native';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { type Theme, useTheme } from '../../../shared/theme';
import { QuietButton } from '../../../shared/ui';
import { CalendarGridIcon } from './CalendarGridIcon';

interface Props {
  /** Only for who takes part: the chat of the outing. */
  onOpenChat?: () => void;
  /** Only for who takes part: adds the outing to their calendar. */
  onAddToCalendar?: () => void;
  addingToCalendar?: boolean;
  /** Only for who takes part and is not the author. */
  onLeave?: () => void;
  leaving?: boolean;
  /** Only for the author. */
  onEdit?: () => void;
  onDelete?: () => void;
}

/**
 * The actions on an outing (TG-868): icon and short name each, deleting apart and in red. The
 * accessible name of each one starts with what is written (WCAG 2.5.3).
 */
export function OutingActionBar({
  onOpenChat,
  onAddToCalendar,
  addingToCalendar,
  onLeave,
  leaving,
  onEdit,
  onDelete,
}: Props) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { colors, iconSizes } = theme;
  const styles = createStyles(theme);
  // The line weight of the navigation bar, and `Chats` is the drawing of its chats tab.
  const icon = { size: iconSizes.lg, color: colors.text.primary };

  return (
    <View testID="outing-actions" style={styles.bar}>
      {onOpenChat ? (
        <QuietButton
          stacked
          label={t('outings.detail.chatShort')}
          accessibilityLabel={t('outings.detail.chat')}
          icon={<Chats {...icon} />}
          onPress={onOpenChat}
        />
      ) : null}
      {onAddToCalendar ? (
        <QuietButton
          stacked
          label={t('outings.detail.calendarShort')}
          accessibilityLabel={t('outings.detail.calendar')}
          icon={<CalendarGridIcon {...icon} />}
          onPress={onAddToCalendar}
          busy={addingToCalendar}
        />
      ) : null}
      {onLeave ? (
        <QuietButton
          stacked
          label={t('outings.detail.leaveShort')}
          accessibilityLabel={t('outings.detail.leave')}
          icon={<SignOut {...icon} />}
          onPress={onLeave}
          busy={leaving}
        />
      ) : null}
      {onEdit ? (
        <QuietButton
          stacked
          label={t('outings.detail.edit')}
          icon={<NotePencil {...icon} />}
          onPress={onEdit}
        />
      ) : null}
      {onDelete ? (
        <>
          <View testID="outing-actions-divider" style={styles.divider} />
          <QuietButton
            stacked
            danger
            label={t('outings.detail.delete')}
            icon={<Trash {...icon} color={colors.state.danger} />}
            onPress={onDelete}
          />
        </>
      ) : null}
    </View>
  );
}

// Purely visual styles, left out of mutation testing on purpose (convencions/testing.md).
// Stryker disable all
function createStyles({ colors, radii, spacing }: Theme) {
  return StyleSheet.create({
    bar: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'space-evenly',
      alignItems: 'center',
      gap: spacing.sm,
      padding: spacing.sm,
      borderRadius: radii.lg,
      // Solid: the danger colour does not reach 4.5:1 on the translucent glass of every theme.
      backgroundColor: colors.surface.glassSolid,
    },
    // Sunk into the bar: the shadow of the edge on one side, its light on the other.
    divider: {
      alignSelf: 'stretch',
      marginVertical: spacing.xs,
      borderLeftWidth: 1,
      borderLeftColor: `${colors.text.secondary}26`,
      borderRightWidth: 1,
      borderRightColor: colors.surface.glassBorder,
    },
  });
}
// Stryker restore all
