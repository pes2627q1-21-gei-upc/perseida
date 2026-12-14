import { Redirect } from 'expo-router';

/**
 * `/chat/direct`: the private chats are in the single list of chats (TG-865). Without this route
 * an old link would open `/chat/[eventId]` with «direct» as the event.
 */
export default function DirectListRoute() {
  return <Redirect href="/chat" />;
}
