import { act, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import { Platform, Text } from 'react-native';

import AppLayout from '../../../app/(app)/_layout';
import * as refreshTokenModule from '../../auth/api/refreshToken';
import * as tokenStorage from '../../auth/tokenStorage';
import { currentUserProviders } from '../../../../__mocks__/currentUser';

// The screens have their own tests: here only that the Agenda tab and the technical sheet of an
// event (TG-55) both resolve inside the app, the sheet off the tab bar.
const EVENT_ID = '01a19288-0000-7000-8000-000000000001';

const stub = (name: string) =>
  function StubScreen() {
    return <Text>{name}</Text>;
  };

function SheetStub() {
  return <Text>event-sheet-route</Text>;
}

function SummaryStub() {
  return <Text>event-summary-route</Text>;
}

async function renderApp(initialUrl: string) {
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

  return renderRouter(
    {
      '(app)/_layout': AppLayout,
      '(app)/index': stub('home-route'),
      '(app)/events/index': stub('events-route'),
      '(app)/events/[id]': SheetStub,
      '(app)/events/summary/[id]': SummaryStub,
      '(app)/chat': stub('chat-route'),
      '(app)/gamification': stub('gamification-route'),
      '(app)/profile': stub('profile-route'),
      '(app)/map': stub('map-route'),
      '(app)/apod': stub('apod-route'),
      login: stub('login-route'),
    },
    { initialUrl, wrapper: currentUserProviders().wrapper },
  );
}

afterEach(() => jest.restoreAllMocks());

describe('Agenda tab and event sheet routes (TG-55)', () => {
  it('still resolves the Agenda tab at /events', async () => {
    const app = await renderApp('/events');

    expect(await screen.findByText('events-route')).toBeOnTheScreen();
    expect(app.getPathname()).toBe('/events');
  });

  it('opens /events/<id> with router.push instead of going back home', async () => {
    const app = await renderApp('/');
    await screen.findByText('home-route');

    await act(async () => {
      router.push(`/events/${EVENT_ID}`);
    });

    expect(app.getPathname()).toBe(`/events/${EVENT_ID}`);
    expect(await screen.findByText('event-sheet-route')).toBeOnTheScreen();
  });

  // TG-964 (US TG-950): the summary of an event is a page. Undeclared in HIDDEN_NESTED_ROUTES the
  // tab layout cannot open it and push sends the person back home (TG-629).
  it('opens /events/summary/<id> with router.push, as its own page and not the technical sheet', async () => {
    const app = await renderApp('/');
    await screen.findByText('home-route');

    await act(async () => {
      router.push(`/events/summary/${EVENT_ID}`);
    });

    expect(app.getPathname()).toBe(`/events/summary/${EVENT_ID}`);
    expect(await screen.findByText('event-summary-route')).toBeOnTheScreen();
    expect(screen.queryByText('event-sheet-route')).toBeNull();
  });

  it('keeps /events/<id> as the technical sheet, next to the summary page', async () => {
    const app = await renderApp('/');
    await screen.findByText('home-route');

    await act(async () => {
      router.push(`/events/${EVENT_ID}`);
    });

    expect(app.getPathname()).toBe(`/events/${EVENT_ID}`);
    expect(await screen.findByText('event-sheet-route')).toBeOnTheScreen();
    expect(screen.queryByText('event-summary-route')).toBeNull();
  });

  it('keeps the bar to the five main tabs, with Agenda once', async () => {
    await renderApp('/');
    await screen.findByText('home-route');

    const role = Platform.OS === 'ios' ? 'button' : 'tab';
    expect(screen.getAllByRole(role).map((tab) => tab.props.accessibilityLabel)).toEqual([
      'Inici',
      'Agenda, Esdeveniments',
      'Xat',
      'Fites, Gamificació',
      'Perfil',
    ]);
  });
});
