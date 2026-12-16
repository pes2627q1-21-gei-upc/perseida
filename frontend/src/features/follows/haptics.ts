import * as Haptics from 'expo-haptics';

/**
 * The «success» tap felt when a follow starts. It is only a bonus: web and some devices have no
 * haptic engine, and then nothing happens and nothing breaks.
 */
export async function hapticSuccess(): Promise<void> {
  try {
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  } catch {
    // No haptics available: the follow itself does not depend on it.
  }
}
