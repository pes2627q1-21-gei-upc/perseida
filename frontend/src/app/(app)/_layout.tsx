import { BlurView } from 'expo-blur';
import { Tabs, useSegments } from 'expo-router';
import { StackActions } from 'expo-router/react-navigation';
import { useTranslation } from 'react-i18next';
import { StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { NotificationsNotice } from '../../features/auth/components/NotificationsNotice';
import { useCurrentUser } from '../../features/auth/hooks/useCurrentUser';
import { useDeviceRegistration } from '../../features/auth/hooks/useDeviceRegistration';
import { useSessionGuard } from '../../features/auth/hooks/useSessionGuard';
import { registerChatExecutors } from '../../features/chat/outbox';
import { registerDirectChatExecutors } from '../../features/direct-chat/outbox';
import { registerSubscriptionExecutors } from '../../features/events/outbox';
import { EventSearchFiltersProvider } from '../../features/events/EventSearchFiltersContext';
import { UserQuickCardProvider } from '../../features/follows/components/UserQuickCardProvider';
import { registerFollowExecutors } from '../../features/follows/outbox';
import { useStartupLanguage } from '../../features/language';
import {
  HIDDEN_NESTED_ROUTES,
  HIDDEN_ROUTES,
  TAB_CONFIG,
} from '../../features/navigation/navigationConfig';
import { useReminderNavigation } from '../../features/notifications/hooks/useReminderNavigation';
import { PendingNotice } from '../../features/offline/PendingNotice';
import { registerOutingExecutors } from '../../features/outings/outbox';
import { registerPostExecutors } from '../../features/posts/outbox';
import { registerQuizExecutors } from '../../features/quiz/outbox';
import { OfflineBanner } from '../../shared/offline/OfflineBanner';
import { useOutboxSync } from '../../shared/offline/useOutboxSync';
import { useQueryPersistence } from '../../shared/offline/useQueryPersistence';
import { useQueuedChatSocket } from '../../features/offline/useQueuedChatSocket';
import { tabBarHeight, useTheme } from '../../shared/theme';
import { useReduceTransparency } from '../../shared/ui';
import { ToastHost } from '../../shared/ui/Toast';

export { SESSION_REFRESH_INTERVAL_MS } from '../../features/auth/hooks/useSessionGuard';

// TG-66: once, before any drain, how each kind kept in the outbox is sent.
registerOutingExecutors();
registerPostExecutors();
registerSubscriptionExecutors();
registerQuizExecutors();
registerChatExecutors();
registerDirectChatExecutors();
registerFollowExecutors();

// Floating glass bar over the scene: purely visual, left out of mutation testing on purpose
// (convencions/testing.md, «Mutation testing»). Screens keep clear of it with useTabBarInset.
// Stryker disable all
const TAB_BAR_FRAME = { position: 'absolute', borderTopWidth: 1, elevation: 0 } as const;
// Stryker restore all

/**
 * Mobile app group (ADR-0020).
 * Route guard & session restoration (TG-43 #233):
 * - Checks session on startup and renews tokens via POST /api/auth/refresh.
 * - Redirects unauthenticated users to /login if tokens are missing or invalid (401).
 * - Periodically renews tokens while inside the app to prevent access token expiry.
 * Navigation tab skeleton (TG-385 #388):
 * - 5 main tabs (Inici, Esdeveniments, Xat, Gamificació, Perfil).
 * - Frutiger Cosmo floating glass tab bar.
 * - Sub-routes (map, apod, meeting-points/[eventId], zones/[eventId]) hidden from the bar with tabBarButton: () => null. Not href: null,
 *   which in expo-router 58 removes the route and sends router.push('/map') back home.
 */
function accessibleName(title: string, short: string | undefined): string {
  return short && short !== title ? `${short}, ${title}` : title;
}

export default function AppLayout() {
  const { t } = useTranslation();
  const theme = useTheme();
  const reduceTransparency = useReduceTransparency();
  const insets = useSafeAreaInsets();
  // In the room of an event or of an outing the composer takes the bottom of the screen: no tab bar there.
  const segments: string[] = useSegments();
  const inChatRoom =
    segments[1] === 'chat' &&
    (segments[2] === '[eventId]' ||
      (segments[2] === 'outing' && segments[3] === '[outingId]') ||
      (segments[2] === 'direct' && segments[3] === '[conversationId]'));
  const isReady = useSessionGuard();
  useStartupLanguage(isReady);
  const notificationsStatus = useDeviceRegistration(isReady);
  // Reminders (TG-75): where a tap leads waits for the session (how they look is in the root layout).
  useReminderNavigation(isReady);
  // The outbox (TG-66) is drained only once the session is ready and the person is known.
  const currentUser = useCurrentUser(isReady);
  useQueryPersistence(isReady, currentUser.data?.id);
  useOutboxSync(isReady ? currentUser.data?.id : undefined);
  // A chat message written without connection keeps the socket open until it is sent.
  useQueuedChatSocket(isReady ? currentUser.data?.id : undefined);

  if (!isReady) {
    return null;
  }

  return (
    <OfflineBanner>
      <PendingNotice userId={currentUser.data?.id}>
        <NotificationsNotice status={notificationsStatus}>
          <UserQuickCardProvider>
            <EventSearchFiltersProvider>
              <Tabs
                // Back returns to the screen a sub-route was opened from, not to the first tab (TG-352).
                backBehavior="history"
                screenOptions={{
                  headerShown: false,
                  tabBarActiveTintColor: theme.colors.brand,
                  tabBarInactiveTintColor: theme.colors.text.secondary,
                  // Labels always below the icon: beside it, a phone in landscape cuts «Gamificació».
                  tabBarLabelPosition: 'below-icon',
                  tabBarStyle: {
                    ...TAB_BAR_FRAME,
                    // The default 49 dp cuts the caption label: room for a 48 dp target plus its label.
                    height: tabBarHeight(insets.bottom),
                    backgroundColor: reduceTransparency
                      ? theme.colors.surface.glassSolid
                      : theme.colors.surface.glass,
                    borderTopColor: theme.colors.surface.glassBorder,
                    ...(inChatRoom && { display: 'none' }),
                  },
                  tabBarBackground: () =>
                    !reduceTransparency ? (
                      <BlurView
                        intensity={theme.blur.glassLight}
                        tint={theme.name === 'dia' ? 'light' : 'dark'}
                        style={StyleSheet.absoluteFill}
                      />
                    ) : null,
                  // WCAG 2.5.8: 48 dp touch target, also when the bar turns compact in landscape (32 dp).
                  tabBarItemStyle: { minHeight: theme.touch.min },
                  tabBarLabelStyle: theme.typography.caption,
                }}
              >
                {TAB_CONFIG.map((item) => {
                  const IconComponent = item.icon;
                  return (
                    <Tabs.Screen
                      key={item.name}
                      name={item.name}
                      // The chat icon always shows the list of chats (TG-972): a room opened from
                      // another tab stays in the chat stack until it is popped to the list.
                      listeners={
                        item.name === 'chat'
                          ? ({ navigation }) => ({
                              tabPress: () => {
                                const stack = navigation
                                  .getState()
                                  .routes.find(
                                    (route: { name: string }) => route.name === 'chat',
                                  )?.state;
                                if (stack?.key) {
                                  navigation.dispatch({
                                    ...StackActions.popTo('index'),
                                    target: stack.key,
                                    // Without it the tab's key is sent as source, which the chat
                                    // stack does not have, and the action is ignored.
                                    source: undefined,
                                  });
                                }
                              },
                            })
                          : undefined
                      }
                      options={{
                        title: t(item.titleKey),
                        // The bar shows the short label where the title does not fit. The accessible name
                        // starts with the visible text and adds the full one (WCAG 2.5.3 Label in Name);
                        // when both read the same it is not repeated.
                        tabBarLabel: t(item.shortTitleKey ?? item.titleKey),
                        tabBarAccessibilityLabel: accessibleName(
                          t(item.titleKey),
                          item.shortTitleKey && t(item.shortTitleKey),
                        ),
                        tabBarButtonTestID: item.testID,
                        tabBarIcon: ({ color, focused, size }) => (
                          <IconComponent
                            size={size ?? 24}
                            color={typeof color === 'string' ? color : theme.colors.brand}
                            weight={focused ? 'fill' : 'regular'}
                          />
                        ),
                      }}
                    />
                  );
                })}

                {[...HIDDEN_ROUTES, ...HIDDEN_NESTED_ROUTES].map((route) => (
                  <Tabs.Screen
                    key={route}
                    name={route}
                    options={{
                      tabBarButton: () => null,
                      // The item wrapper keeps a flex: 1 slot even with no button: drop it too.
                      tabBarItemStyle: { display: 'none' },
                      tabBarStyle: { display: 'none' },
                    }}
                  />
                ))}
              </Tabs>
            </EventSearchFiltersProvider>
          </UserQuickCardProvider>
        </NotificationsNotice>
      </PendingNotice>
      <ToastHost />
    </OfflineBanner>
  );
}
