import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import * as ReactNative from 'react-native';
import {
  AccessibilityInfo,
  Platform,
  StyleSheet,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

import { problemResponse } from '../../../../__mocks__/apod';
import { pendingResponses } from '../../../../__mocks__/pendingResponses';
import { makeStory, STORY_EVENT_ID } from '../../../../__mocks__/stories';
import i18n from '../../../shared/i18n';
import { colors } from '../../../shared/theme';
import { saveTokens } from '../../auth/tokenStorage';
import type { Story } from '../api/stories';
import { StoryViewer } from './StoryViewer';

// SecureStore is native: an in-memory store stands in for the device keychain.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

const LAIA = 'Foto de Laia de l’esdeveniment';
const CLOSE = 'Tanca la foto';
const DELETE = 'Esborra';
const QUESTION = 'Vols esborrar aquesta foto? No es pot desfer.';
const REVIEWING = 'S’està revisant: només la veus tu.';

let client: QueryClient;
const pending = pendingResponses();

function mockDelete(respond: () => Response | Promise<Response>) {
  const calls: string[] = [];
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    calls.push(`${request.method} ${new URL(request.url).pathname}`);
    return respond();
  });
  return calls;
}

const deleted = () => new Response(null, { status: 204 });

async function renderViewer({
  story = makeStory(1),
  own = false,
  onClose = jest.fn(),
}: { story?: Story; own?: boolean; onClose?: () => void } = {}) {
  await render(
    <QueryClientProvider client={client}>
      <StoryViewer eventId={STORY_EVENT_ID} story={story} own={own} onClose={onClose} />
    </QueryClientProvider>,
  );
  return onClose;
}

/** The delete button of the viewer, then the one of the dialog that asks. */
async function pressDelete() {
  await fireEvent.press(screen.getByRole('button', { name: DELETE }));
}
async function confirmDelete() {
  await pressDelete();
  const buttons = screen.getAllByRole('button', { name: DELETE });
  await fireEvent.press(buttons[buttons.length - 1]!);
}

beforeEach(async () => {
  client = new QueryClient();
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  // 5 hours before the story of the mock expires.
  jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-09T07:00:00Z'));
});

afterEach(async () => {
  await pending.release();
  client.clear();
  jest.restoreAllMocks();
});

describe('StoryViewer (TG-68 criterion 10)', () => {
  it('shows the photo with its alternative text, the author and the time left', async () => {
    await renderViewer();

    const image = screen.getByLabelText(LAIA);
    // Without this the screen readers of iOS and Android skip the image and its text.
    expect(image.props.accessible).toBe(true);
    expect(image.props.source).toEqual({ uri: 'http://api.test/media/stories/photo-1.jpg' });
    expect(screen.getByRole('header', { name: 'Laia' })).toBeOnTheScreen();
    expect(screen.getByText('Queden 5 h')).toBeOnTheScreen();
    expect(screen.queryByText(REVIEWING)).toBeNull();
  });

  it('gives the generic name to an author without one', async () => {
    const author = { id: '01a1bd9a-0000-7000-8000-0000000000aa', name: null };

    await renderViewer({ story: makeStory(1, { author }) });

    expect(screen.getByRole('header', { name: 'Usuari/a #0000aa' })).toBeOnTheScreen();
  });

  it('says that a photo still in review is only seen by its author', async () => {
    await renderViewer({ story: makeStory(1, { status: 'pending' }), own: true });

    expect(screen.getByText(REVIEWING)).toBeOnTheScreen();
  });

  it('closes with its button and with the back gesture', async () => {
    const onClose = await renderViewer();

    await fireEvent.press(screen.getByRole('button', { name: CLOSE }));
    await fireEvent(screen.getByTestId('story-viewer'), 'requestClose');

    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('has no way to delete the photo of someone else', async () => {
    await renderViewer();

    expect(screen.queryByRole('button', { name: DELETE })).toBeNull();
  });
});

describe('StoryViewer, deleting the own photo (TG-68 criterion 5)', () => {
  it('asks first, and cancelling deletes nothing', async () => {
    const calls = mockDelete(deleted);
    const onClose = await renderViewer({ own: true });
    expect(screen.queryByText(QUESTION)).toBeNull();

    await pressDelete();
    expect(screen.getByText(QUESTION)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel·la' }));

    expect(screen.queryByText(QUESTION)).toBeNull();
    expect(calls).toEqual([]);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('deletes it after confirming, and closes', async () => {
    const calls = mockDelete(deleted);
    const onClose = await renderViewer({ own: true });

    await confirmDelete();

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(calls).toEqual([`DELETE /api/stories/${makeStory(1).id}`]);
  });

  it('closes the dialog at once, and the button stays busy while deleting', async () => {
    mockDelete(() => pending.neverAnswered());
    await renderViewer({ own: true });

    await confirmDelete();

    // Two modals closing together can leave an iPhone deaf to touches.
    expect(screen.queryByText(QUESTION)).toBeNull();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: DELETE }).props.accessibilityState).toMatchObject({
        busy: true,
      }),
    );
  });

  it('reads the error out on iOS', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    mockDelete(() => problemResponse(503, 'MEDIA_UNAVAILABLE'));
    await renderViewer({ own: true });

    await confirmDelete();

    await waitFor(() => expect(announce).toHaveBeenCalledWith(i18n.t('errors.MEDIA_UNAVAILABLE')));
  });

  it('stays open and says why when it could not be deleted', async () => {
    mockDelete(() => problemResponse(503, 'MEDIA_UNAVAILABLE'));
    const onClose = await renderViewer({ own: true });

    await confirmDelete();

    expect(await screen.findByRole('alert')).toHaveTextContent(i18n.t('errors.MEDIA_UNAVAILABLE'));
    expect(screen.queryByText(QUESTION)).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('has a text for a photo that no longer exists', async () => {
    mockDelete(() => problemResponse(404, 'STORY_NOT_FOUND'));
    await renderViewer({ own: true });

    await confirmDelete();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Aquesta foto ja no està disponible.',
    );
  });
});

describe('StoryViewer, large text and reflow (WCAG 1.4.4 and 1.4.10)', () => {
  // Contract: the ScrollView of the viewer has testID `story-viewer-scroll`.
  const scroll = () => screen.getByTestId('story-viewer-scroll');

  it('keeps the name, the delete button and the error inside one ScrollView', async () => {
    await renderViewer({ own: true });

    const inside = within(scroll());
    expect(inside.getByRole('header', { name: 'Laia' })).toBeOnTheScreen();
    expect(inside.getByRole('button', { name: CLOSE })).toBeOnTheScreen();
    expect(inside.getByRole('button', { name: DELETE })).toBeOnTheScreen();
  });

  it('lets the content grow at least to the screen: flexGrow 1', async () => {
    await renderViewer();

    const style = StyleSheet.flatten(scroll().props.contentContainerStyle);
    expect(style).toMatchObject({ flexGrow: 1 });
  });

  it('gives the photo a minimum height of 240 and keeps it flexible', async () => {
    await renderViewer();

    const style = StyleSheet.flatten(screen.getByLabelText(LAIA).props.style);
    expect(style).toMatchObject({ flex: 1, minHeight: 240 });
  });

  it('keeps the error and the delete button reachable by scrolling', async () => {
    mockDelete(() => problemResponse(503, 'MEDIA_UNAVAILABLE'));
    await renderViewer({ own: true });

    await confirmDelete();

    const alert = await screen.findByRole('alert');
    const inside = within(scroll());
    expect(inside.getByRole('alert')).toBe(alert);
    expect(inside.getByRole('button', { name: DELETE })).toBeOnTheScreen();
  });

  it('keeps the confirmation dialog outside the ScrollView', async () => {
    await renderViewer({ own: true });

    await pressDelete();

    expect(screen.getByText(QUESTION)).toBeOnTheScreen();
    expect(within(scroll()).queryByText(QUESTION)).toBeNull();
  });
});

describe('StoryViewer, delete as a compact icon (TG-929)', () => {
  const deleteButton = () => screen.getByRole('button', { name: DELETE });

  it('is a button with a trash icon and a small label «Esborra»', async () => {
    await renderViewer({ own: true });

    const button = deleteButton();
    const trash = screen.root!.queryAll((node) => {
      if (typeof node.props.className !== 'string' || !node.props.className.startsWith('trash-')) {
        return false;
      }
      for (let up = node.parent; up; up = up.parent) if (up === button) return true;
      return false;
    });
    expect(trash.length).toBeGreaterThan(0);
    const fontSize = StyleSheet.flatten(
      within(button).getByText(DELETE).props.style as StyleProp<TextStyle>,
    )?.fontSize;
    expect(fontSize).toBeLessThanOrEqual(12);
  });

  it('uses the danger colour of the theme', async () => {
    jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('light');
    await renderViewer({ own: true });

    const style = StyleSheet.flatten(
      within(deleteButton()).getByText(DELETE).props.style as StyleProp<TextStyle>,
    );
    expect(style?.color).toBe(colors.dia.state.danger);
  });

  it('is a touch target of at least 44 pt', async () => {
    await renderViewer({ own: true });

    const style = StyleSheet.flatten(deleteButton().props.style as StyleProp<ViewStyle>);
    expect(style?.minHeight).toBeGreaterThanOrEqual(44);
    expect(style?.minWidth).toBeGreaterThanOrEqual(44);
  });

  it('sits at the right of the column', async () => {
    await renderViewer({ own: true });

    const button = deleteButton();
    const own = StyleSheet.flatten(button.props.style as StyleProp<ViewStyle>);
    const parent = StyleSheet.flatten(button.parent?.props.style as StyleProp<ViewStyle>);
    expect(own?.alignSelf === 'flex-end' || parent?.justifyContent === 'flex-end').toBe(true);
  });

  it('keeps its hint', async () => {
    await renderViewer({ own: true });

    expect(deleteButton().props.accessibilityHint).toBe(i18n.t('stories.viewer.deleteHint'));
  });

  it('while deleting, is busy and a new tap does not ask again', async () => {
    mockDelete(() => pending.neverAnswered());
    await renderViewer({ own: true });
    await confirmDelete();
    await waitFor(() => expect(deleteButton()).toBeBusy());

    await fireEvent.press(deleteButton());

    expect(screen.queryByText(QUESTION)).toBeNull();
  });

  it('still asks for confirmation before deleting', async () => {
    await renderViewer({ own: true });

    await pressDelete();

    expect(screen.getByText(QUESTION)).toBeOnTheScreen();
  });
});
