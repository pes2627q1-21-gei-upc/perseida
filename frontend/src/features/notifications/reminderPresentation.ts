import * as Notifications from 'expo-notifications';
import type { TFunction } from 'i18next';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform } from 'react-native';

import { colors } from '../../shared/theme';
import { parseReminderPayload } from './reminderPayload';

/** Android channel the backend's reminders are sent to (also `defaultChannel` in app.json). */
export const REMINDER_CHANNEL_ID = 'event-reminders';

// A soft double pulse: noticeable, not alarming (reminders are not emergencies).
const VIBRATION_PATTERN = [0, 200, 120, 200];

/**
 * How reminders look (TG-75): while the app is open they (and only they, never a chat push) show as a banner, in the list and with
 * sound (no badge), and on Android they go to a high-importance channel with translated texts
 * and the sky accent as its light. Calling it again re-applies the texts (language change).
 * It never throws: a notification that looks plain is better than a broken app.
 */
export async function configureReminderPresentation(t: TFunction): Promise<void> {
  try {
    Notifications.setNotificationHandler({
      handleNotification: async (notification) => {
        // Only reminders are shown with the app open; any other push (chat) stays as it was.
        const isReminder = parseReminderPayload(notification.request.content.data) !== null;
        return {
          shouldShowBanner: isReminder,
          shouldShowList: isReminder,
          shouldPlaySound: isReminder,
          shouldSetBadge: false,
        };
      },
    });
    if (Platform.OS !== 'android') return;
    await Notifications.setNotificationChannelAsync(REMINDER_CHANNEL_ID, {
      name: t('notifications.reminders.channel'),
      description: t('notifications.reminders.channelDescription'),
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: VIBRATION_PATTERN,
      lightColor: colors.dia.accentGlow,
    });
  } catch {
    // Presentation is a nicety: it must never break the app.
  }
}

/**
 * Applies the presentation as soon as the app starts (it does not depend on the session: a push
 * can arrive with the app closed or before the login), and again when the language changes.
 */
export function useReminderPresentation(): void {
  const { t, i18n } = useTranslation();
  const language = i18n.language;

  useEffect(() => {
    void configureReminderPresentation(t);
    // `t` changes with the language; `language` is the signal that re-applies the channel texts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language]);
}
