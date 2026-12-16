import { act, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import { Text } from 'react-native';

import AppLayout from '../../../app/(app)/_layout';
import ChatRoomRoute from '../../../app/(app)/chat/[eventId]';
import ChatOutingRoute from '../../../app/(app)/chat/outing/[outingId]';
import ChatIndexRoute from '../../../app/(app)/chat/index';
import ChatLayout from '../../../app/(app)/chat/_layout';
import * as refreshTokenModule from '../../auth/api/refreshToken';
import * as tokenStorage from '../../auth/tokenStorage';
import { currentUserProviders } from '../../../../__mocks__/currentUser';

// TG-972: a room opened from another tab stayed in the chat tab, with the state it had.
jest.mock('../../chat/components/ChatRoomsScreen', () => {
  const { Text: MockText } = jest.requireActual('react-native');
  return { ChatRoomsScreen: () => <MockText>chat-rooms-screen</MockText> };
});
let mockMounts = 0;
jest.mock('../../chat/components/ChatRoomScreen', () => {
  const { Text: MockText } = jest.requireActual('react-native');
  const { useState: useMockState } = jest.requireActual('react');
  return {
    ChatRoomScreen: ({ eventId, outingId }: { eventId?: string; outingId?: string }) => {
      // The number of the instance: a new one has none of the state of the one before.
      const [instance] = useMockState(() => ++mockMounts);
      return <MockText>{`room:${eventId ?? outingId}#${instance}`}</MockText>;
    },
  };
});

const ID = '01a19288-0000-7000-8000-000000000001';

const stub = (name: string) =>
  function StubScreen() {
    return <Text>{name}</Text>;
  };

async function renderApp() {
  jest.spyOn(tokenStorage, 'getTokens').mockResolvedValue({
    accessToken: 'valid-acc',
    refreshToken: 'valid-ref',
  });
  jest.spyOn(refreshTokenModule, 'refreshSession').mockResolvedValue({
    access_token: 'new-acc',
    refresh_token: 'new-ref',
    token_type: 'bearer',
    expires_in: 900,
  });
  const app = await renderRouter(
    {
      '(app)/_layout': AppLayout,
      '(app)/index': stub('home-route'),
      '(app)/events/index': stub('events-route'),
      '(app)/events/summary/[id]': stub('summary-route'),
      '(app)/chat/_layout': ChatLayout,
      '(app)/chat/index': ChatIndexRoute,
      '(app)/chat/[eventId]': ChatRoomRoute,
      '(app)/chat/outing/[outingId]': ChatOutingRoute,
      '(app)/gamification': stub('gamification-route'),
      '(app)/profile': stub('profile-route'),
      login: stub('login-route'),
    },
    { initialUrl: '/events', wrapper: currentUserProviders().wrapper },
  );
  await screen.findByText('events-route');
  return app;
}

const go = (action: () => void) => act(async () => action());

beforeEach(() => {
  mockMounts = 0;
});
afterEach(() => jest.restoreAllMocks());

describe.each([
  ['an event', `/chat/${ID}?from=summary`],
  ['an outing', `/chat/outing/${ID}`],
])('The chat tab after the room of %s was opened from another tab (TG-972)', (_name, room) => {
  async function openAndLeave() {
    const app = await renderApp();
    await go(() => router.push(`/events/summary/${ID}`));
    await go(() => router.push(room));
    await screen.findByText(`room:${ID}#1`);
    await go(() => router.back());
    return app;
  }

  it('shows the list of chats, not that room, when its icon is pressed', async () => {
    const app = await openAndLeave();
    await go(() => router.navigate('/events'));

    await fireEvent.press(screen.getByTestId('tab-chat'));

    expect(await screen.findByText('chat-rooms-screen')).toBeVisible();
    expect(app.getPathname()).toBe('/chat');
    expect(screen.queryByText(/^room:/)).toBeNull();
  });

  it('opens the room anew, without what it kept, the next time', async () => {
    await openAndLeave();

    await go(() => router.push(room));

    expect(await screen.findByText(`room:${ID}#2`)).toBeVisible();
  });
});

describe('Going back from the summary of an event after its chat (TG-972)', () => {
  const OTHER_ID = '01a19288-0000-7000-8000-000000000002';

  /** Opens the room from the summary and leaves it as its back arrow does (`from=summary`). */
  async function visitRoom(id: string) {
    await go(() => router.push(`/events/summary/${id}`));
    await go(() => router.push(`/chat/${id}?from=summary`));
    await go(() => {
      router.back();
      router.navigate(`/events/summary/${id}`);
    });
  }

  it('returns to the events, not to the room of an event seen before', async () => {
    const app = await renderApp();
    await visitRoom(ID);
    await go(() => router.back());

    await visitRoom(OTHER_ID);
    expect(app.getPathname()).toBe(`/events/summary/${OTHER_ID}`);
    await go(() => router.back());

    expect(app.getPathname()).toBe('/events');
  });

  it('returns to the events when the list of chats was visited before', async () => {
    const app = await renderApp();
    await go(() => router.navigate('/chat'));
    await go(() => router.navigate('/events'));

    await visitRoom(ID);
    expect(app.getPathname()).toBe(`/events/summary/${ID}`);
    await go(() => router.back());

    expect(app.getPathname()).toBe('/events');
  });
});
