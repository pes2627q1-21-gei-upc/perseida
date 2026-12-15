import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import * as ReactNative from 'react-native';
import {
  AccessibilityInfo,
  StyleSheet,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { EVENT_ID, makePost } from '../../../../__mocks__/posts';
import i18n from '../../../shared/i18n';
import { colors } from '../../../shared/theme';
import { saveTokens } from '../../auth/tokenStorage';
import { formatEventDateTime } from '../../events/formatEvent';
import type { Post } from '../api/posts';
import { PostItem } from './PostItem';

// SecureStore is native: an in-memory store stands in for the device keychain.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

// The call to the API of reports has its own tests: here it is the boundary.
const mockCreateReport = jest.fn();
jest.mock('../../reports/api/reports', () => ({
  createReport: (...args: unknown[]) => mockCreateReport(...args),
}));

let client: QueryClient;

interface Call {
  method: string;
  pathname: string;
  body: unknown;
}

function mockFetch(respond: (call: Call) => Response) {
  const calls: Call[] = [];
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const text = await request.text();
    const call = {
      method: request.method,
      pathname: new URL(request.url).pathname,
      body: text ? JSON.parse(text) : undefined,
    };
    calls.push(call);
    return respond(call);
  });
  return calls;
}

async function renderItem(post: Post, own: boolean) {
  return render(
    <QueryClientProvider client={client}>
      <PostItem eventId={EVENT_ID} post={post} own={own} />
    </QueryClientProvider>,
  );
}

beforeEach(async () => {
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  mockCreateReport.mockReset();
  mockCreateReport.mockResolvedValue({});
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
});

afterEach(() => {
  client.clear();
  jest.restoreAllMocks();
});

describe('PostItem', () => {
  it('shows the author, the date and the text (TG-628 criterion 2)', async () => {
    const post = makePost(1);
    await renderItem(post, false);

    expect(screen.getByText('Ana')).toBeTruthy();
    expect(screen.getByText(formatEventDateTime(post.created_at, i18n.language))).toBeTruthy();
    expect(screen.getByText('Publicació 1')).toBeTruthy();
    expect(screen.queryByText('editada')).toBeNull();
  });

  it('names an author without a profile name with a generic name and a short tag', async () => {
    const author = { id: '01a1bd9a-0000-7000-8000-00000000c0de', name: null };
    await renderItem(makePost(1, { author }), false);

    expect(screen.getByText('Usuari/a #00c0de')).toBeTruthy();
  });

  it('says when the post was edited', async () => {
    await renderItem(makePost(1, { edited_at: '2026-11-17T11:00:00Z' }), false);

    expect(screen.getByText('editada')).toBeTruthy();
  });

  it('shows markup and addresses as plain text, never as a link (criterion 6, ADR-0024)', async () => {
    const text = '<b>Hola</b> https://example.com';
    await renderItem(makePost(1, { text }), false);

    expect(screen.getByText(text)).toBeTruthy();
    // No link at all: the name of the author is a button that opens their card (TG-62), never the text.
    expect(screen.queryAllByRole('link')).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Ana' })).toBeTruthy();
  });

  it('offers no edit or delete on the posts of other people', async () => {
    await renderItem(makePost(1), false);

    expect(screen.queryByRole('button', { name: 'Edita' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Esborra' })).toBeNull();
  });

  it('edits an own post inline and goes back to the text after saving (criterion 3)', async () => {
    const calls = mockFetch(() => jsonResponse(makePost(1, { text: 'Corregit' })));
    await renderItem(makePost(1), true);

    await fireEvent.press(screen.getByRole('button', { name: 'Edita' }));
    const field = screen.getByLabelText('La teva publicació');
    expect(field.props.value).toBe('Publicació 1');
    await fireEvent.changeText(field, 'Corregit');
    await fireEvent.press(screen.getByRole('button', { name: 'Desa' }));

    await waitFor(() => expect(screen.queryByLabelText('La teva publicació')).toBeNull());
    // Back to the normal view: its actions are offered again.
    expect(screen.getByRole('button', { name: 'Edita' })).toBeOnTheScreen();
    expect(calls[0]).toMatchObject({
      method: 'PATCH',
      pathname: `/api/posts/${makePost(1).id}`,
      body: { text: 'Corregit' },
    });
  });

  it('leaves the edit without saving on cancel', async () => {
    const calls = mockFetch(() => jsonResponse(makePost(1)));
    await renderItem(makePost(1), true);

    await fireEvent.press(screen.getByRole('button', { name: 'Edita' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel·la' }));

    expect(screen.queryByLabelText('La teva publicació')).toBeNull();
    expect(screen.getByText('Publicació 1')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Edita' })).toBeOnTheScreen();
    expect(calls).toHaveLength(0);
  });

  it('asks for confirmation before deleting and does nothing on cancel (criterion 4)', async () => {
    const calls = mockFetch(() => new Response(null, { status: 204 }));
    await renderItem(makePost(1), true);

    await fireEvent.press(screen.getByRole('button', { name: 'Esborra' }));
    // Announced, since the button that had the focus is gone (WCAG 2.4.3, 4.1.3).
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Vols esborrar aquesta publicació? No es pot desfer.',
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel·la' }));

    expect(screen.queryByText('Vols esborrar aquesta publicació? No es pot desfer.')).toBeNull();
    expect(screen.getByRole('button', { name: 'Esborra' })).toBeOnTheScreen();
    expect(calls).toHaveLength(0);
  });

  it('deletes the post once confirmed (criterion 4)', async () => {
    const calls = mockFetch(() => new Response(null, { status: 204 }));
    await renderItem(makePost(1), true);

    await fireEvent.press(screen.getByRole('button', { name: 'Esborra' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Esborra' }));

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toMatchObject({ method: 'DELETE', pathname: `/api/posts/${makePost(1).id}` });
  });

  it('announces a failed delete with the translated message', async () => {
    mockFetch(() => problemResponse(403, 'POST_FORBIDDEN'));
    await renderItem(makePost(1), true);

    await fireEvent.press(screen.getByRole('button', { name: 'Esborra' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Esborra' }));

    // The confirmation question is an alert too: the error is the other one.
    expect(
      await screen.findByRole('alert', {
        name: 'Només qui ha escrit aquesta publicació la pot editar o esborrar.',
      }),
    ).toBeOnTheScreen();
  });

  it('reads a failed delete out on Android and iOS too (TG-858)', async () => {
    mockFetch(() => problemResponse(403, 'POST_FORBIDDEN'));
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    announce.mockClear();
    await renderItem(makePost(1), true);
    const message = 'Només qui ha escrit aquesta publicació la pot editar o esborrar.';

    await fireEvent.press(screen.getByRole('button', { name: 'Esborra' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Esborra' }));

    const error = await screen.findByText(message);
    expect(error.props.accessibilityLiveRegion).toBe('polite');
    expect(announce).toHaveBeenCalledWith(message);
  });

  it('explains what edit and delete do to screen reader users (WCAG 2.5.3, 3.3.2)', async () => {
    await renderItem(makePost(1), true);

    expect(screen.getByRole('button', { name: 'Edita' }).props.accessibilityHint).toBe(
      'Edita el text de la teva publicació',
    );
    expect(screen.getByRole('button', { name: 'Esborra' }).props.accessibilityHint).toBe(
      "Demana confirmació abans d'esborrar la publicació",
    );
  });

  it('forgets a failed delete when the deletion is asked again', async () => {
    mockFetch(() => problemResponse(403, 'POST_FORBIDDEN'));
    await renderItem(makePost(1), true);
    const message = 'Només qui ha escrit aquesta publicació la pot editar o esborrar.';

    await fireEvent.press(screen.getByRole('button', { name: 'Esborra' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Esborra' }));
    expect(await screen.findByText(message)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel·la' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Esborra' }));

    await waitFor(() => expect(screen.queryByText(message)).toBeNull());
  });
});

describe('PostItem, the focus goes back to the action after a confirmation or an edit (TG-929 criteri 7)', () => {
  let sendFocus: jest.SpyInstance;
  beforeEach(() => {
    sendFocus = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation();
    sendFocus.mockClear();
  });

  function focusedElement() {
    const call = sendFocus.mock.calls.at(-1) as [unknown, string] | undefined;
    expect(call?.[1]).toBe('focus');
    // The mocked View the ref points to: it carries the props of the button.
    return (call?.[0] as { props?: { accessibilityLabel?: string } } | undefined)?.props
      ?.accessibilityLabel;
  }

  it('cancelling the delete confirmation gives the focus back to «Esborra»', async () => {
    await renderItem(makePost(1), true);
    await fireEvent.press(screen.getByRole('button', { name: 'Esborra' }));
    sendFocus.mockClear();

    await fireEvent.press(screen.getByRole('button', { name: 'Cancel·la' }));

    await waitFor(() => expect(sendFocus).toHaveBeenCalledTimes(1));
    expect(focusedElement()).toBe('Esborra');
  });

  it('cancelling the edit gives the focus back to «Edita»', async () => {
    mockFetch(() => jsonResponse(makePost(1)));
    await renderItem(makePost(1), true);
    await fireEvent.press(screen.getByRole('button', { name: 'Edita' }));
    sendFocus.mockClear();

    await fireEvent.press(screen.getByRole('button', { name: 'Cancel·la' }));

    await waitFor(() => expect(sendFocus).toHaveBeenCalledTimes(1));
    expect(focusedElement()).toBe('Edita');
  });

  it('saving the edit gives the focus back to «Edita»', async () => {
    mockFetch(() => jsonResponse(makePost(1, { text: 'Corregit' })));
    await renderItem(makePost(1), true);
    await fireEvent.press(screen.getByRole('button', { name: 'Edita' }));
    await fireEvent.changeText(screen.getByLabelText('La teva publicació'), 'Corregit');
    sendFocus.mockClear();

    await fireEvent.press(screen.getByRole('button', { name: 'Desa' }));

    await waitFor(() => expect(sendFocus).toHaveBeenCalledTimes(1));
    expect(focusedElement()).toBe('Edita');
  });

  it('does not move the focus when it is first drawn', async () => {
    await renderItem(makePost(1), true);
    expect(sendFocus).not.toHaveBeenCalled();
  });
});

describe('PostItem, report (TG-80 criteris 1 i 3)', () => {
  it('offers «Denunciar» on the post of someone else and reports it as a post', async () => {
    const post = makePost(1);
    await renderItem(post, false);

    await fireEvent.press(screen.getByRole('button', { name: 'Denunciar' }));
    expect(screen.getByRole('header', { name: 'Denuncia aquest contingut' })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('radio', { name: 'Contingut ofensiu' }));
    await fireEvent.press(
      within(screen.getByTestId('confirm-dialog')).getByRole('button', { name: 'Denunciar' }),
    );

    await waitFor(() => expect(mockCreateReport).toHaveBeenCalledTimes(1));
    expect(mockCreateReport.mock.calls[0]?.[0]).toMatchObject({
      contentType: 'post',
      contentId: post.id,
      reason: 'offensive',
    });
    expect(await screen.findByText('Denúncia enviada. Gràcies.')).toBeOnTheScreen();
  });

  it('offers no way to report the own post of the person', async () => {
    await renderItem(makePost(1), true);

    expect(screen.queryByRole('button', { name: 'Denunciar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Denunciar' })).toBeNull();
  });
});

describe('PostItem, the photo of a post (TG-96)', () => {
  it('TG-96 shows the photo under the text, from the API, named after its author', async () => {
    await renderItem(makePost(1, { image_url: '/media/posts/a.jpg' }), false);

    const photo = screen.getByLabelText('Foto de la publicació de Ana');
    expect(photo.props.source).toEqual({ uri: 'http://api.test/media/posts/a.jpg' });
  });

  it('TG-96 keeps the proportion of the photo once it loads, 4:3 until then', async () => {
    await renderItem(makePost(1, { image_url: '/media/posts/a.jpg' }), false);
    const photo = () => screen.getByLabelText('Foto de la publicació de Ana');
    const ratio = () => StyleSheet.flatten(photo().props.style).aspectRatio;
    expect(ratio()).toBe(4 / 3);

    await fireEvent(photo(), 'load', { nativeEvent: { source: { width: 0, height: 0 } } });
    expect(ratio()).toBe(4 / 3);

    await fireEvent(photo(), 'load', { nativeEvent: { source: { width: 1600, height: 900 } } });
    expect(ratio()).toBe(16 / 9);
  });

  it('TG-96 on the web takes the proportion from the loaded image, which has no source', async () => {
    // react-native-web passes the DOM load event: the size is in target.naturalWidth/Height.
    await renderItem(makePost(1, { image_url: '/media/posts/a.jpg' }), false);
    const photo = () => screen.getByLabelText('Foto de la publicació de Ana');
    const ratio = () => StyleSheet.flatten(photo().props.style).aspectRatio;

    await fireEvent(photo(), 'load', {
      nativeEvent: { target: { naturalWidth: 0, naturalHeight: 0 } },
    });
    expect(ratio()).toBe(4 / 3);

    await fireEvent(photo(), 'load', {
      nativeEvent: { target: { naturalWidth: 2048, naturalHeight: 1365 } },
    });
    expect(ratio()).toBe(2048 / 1365);
  });

  it.each([
    ['only the height known', { source: { width: 0, height: 900 } }],
    ['only the width known', { source: { width: 1600, height: 0 } }],
    ['only the height known, on the web', { target: { naturalWidth: 0, naturalHeight: 900 } }],
    ['only the width known, on the web', { target: { naturalWidth: 1600, naturalHeight: 0 } }],
    ['no size at all', {}],
  ])('TG-96 keeps the 4:3 frame when the loaded photo has %s', async (_case, nativeEvent) => {
    await renderItem(makePost(1, { image_url: '/media/posts/a.jpg' }), false);
    const photo = () => screen.getByLabelText('Foto de la publicació de Ana');

    await fireEvent(photo(), 'load', { nativeEvent });

    expect(StyleSheet.flatten(photo().props.style).aspectRatio).toBe(4 / 3);
  });

  it.each([
    ['portrait', 900, 1600],
    ['landscape', 1600, 900],
    ['square', 1200, 1200],
    ['very elongated portrait', 1, 2048],
  ] as const)(
    'TG-924 keeps a %s photo proportional, contained, and bounded in the feed card',
    async (_shape, width, height) => {
      await renderItem(makePost(1, { image_url: '/media/posts/a.jpg' }), false);
      const photo = screen.getByLabelText('Foto de la publicació de Ana');

      await fireEvent(photo, 'load', { nativeEvent: { source: { width, height } } });

      const style = StyleSheet.flatten(photo.props.style);
      expect(style.aspectRatio).toBe(width / height);
      expect(style.width).toBe('100%');
      expect(style.maxHeight).toBe(320);
      expect(photo.props.resizeMode).toBe('contain');
    },
  );

  it('TG-96 a post without photo shows none', async () => {
    await renderItem(makePost(1), false);

    expect(screen.queryByLabelText(/^Foto de la publicació/)).toBeNull();
  });

  it('TG-96 never loads a photo from outside the media of the API', async () => {
    await renderItem(makePost(1, { image_url: 'https://evil.test/a.jpg' }), false);

    expect(screen.queryByLabelText(/^Foto de la publicació/)).toBeNull();
  });
});

/** Whether `node` is `ancestor` or sits inside it. */
function isInside(node: { parent: unknown }, ancestor: unknown) {
  let current: { parent: unknown } | null = node;
  while (current) {
    if (current === ancestor) return true;
    current = current.parent as { parent: unknown } | null;
  }
  return false;
}

/** The phosphor icon of a button, found by the name of the icon in the class of its svg. */
function hasIcon(button: ReturnType<typeof screen.getByRole>, name: string) {
  return (
    screen.root!.queryAll(
      (node) =>
        typeof node.props.className === 'string' &&
        node.props.className.startsWith(`${name}-`) &&
        isInside(node, button),
    ).length > 0
  );
}

function labelOf(button: ReturnType<typeof screen.getByRole>, text: string) {
  return within(button).getByText(text);
}

describe('PostItem, compact actions with icons (TG-929)', () => {
  it('own post: «Edita» is a button with a pencil icon and its small label', async () => {
    await renderItem(makePost(1), true);

    const edit = screen.getByRole('button', { name: 'Edita' });
    expect(hasIcon(edit, 'note-pencil')).toBe(true);
    const fontSize = StyleSheet.flatten(
      labelOf(edit, 'Edita').props.style as StyleProp<TextStyle>,
    )?.fontSize;
    expect(fontSize).toBeLessThanOrEqual(12);
  });

  it('own post: «Esborra» is a button with a trash icon and its small label', async () => {
    await renderItem(makePost(1), true);

    const remove = screen.getByRole('button', { name: 'Esborra' });
    expect(hasIcon(remove, 'trash')).toBe(true);
    const fontSize = StyleSheet.flatten(
      labelOf(remove, 'Esborra').props.style as StyleProp<TextStyle>,
    )?.fontSize;
    expect(fontSize).toBeLessThanOrEqual(12);
  });

  it('«Esborra» uses the danger colour and «Edita» does not', async () => {
    jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('light');
    await renderItem(makePost(1), true);

    const colorOf = (button: ReturnType<typeof screen.getByRole>, text: string) =>
      StyleSheet.flatten(labelOf(button, text).props.style as StyleProp<TextStyle>)?.color;
    expect(colorOf(screen.getByRole('button', { name: 'Esborra' }), 'Esborra')).toBe(
      colors.dia.state.danger,
    );
    expect(colorOf(screen.getByRole('button', { name: 'Edita' }), 'Edita')).not.toBe(
      colors.dia.state.danger,
    );
  });

  it('both are touch targets of at least 44 pt', async () => {
    await renderItem(makePost(1), true);

    for (const name of ['Edita', 'Esborra']) {
      const style = StyleSheet.flatten(
        screen.getByRole('button', { name }).props.style as StyleProp<ViewStyle>,
      );
      expect(style?.minHeight).toBeGreaterThanOrEqual(44);
      expect(style?.minWidth).toBeGreaterThanOrEqual(44);
    }
  });

  it('they sit together at the right of the card', async () => {
    await renderItem(makePost(1), true);

    const edit = screen.getByRole('button', { name: 'Edita' });
    const remove = screen.getByRole('button', { name: 'Esborra' });
    expect(edit.parent).toBe(remove.parent);
    expect(
      StyleSheet.flatten(edit.parent?.props.style as StyleProp<ViewStyle>)?.justifyContent,
    ).toBe('flex-end');
  });

  it('keep their hints', async () => {
    await renderItem(makePost(1), true);

    expect(screen.getByRole('button', { name: 'Edita' }).props.accessibilityHint).toBe(
      'Edita el text de la teva publicació',
    );
    expect(screen.getByRole('button', { name: 'Esborra' }).props.accessibilityHint).toBe(
      "Demana confirmació abans d'esborrar la publicació",
    );
  });

  it('«Edita» still opens the inline editor and hides the actions meanwhile', async () => {
    await renderItem(makePost(1), true);

    await fireEvent.press(screen.getByRole('button', { name: 'Edita' }));

    expect(screen.getByLabelText('La teva publicació')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Esborra' })).toBeNull();
  });

  it('«Esborra» still asks before deleting, and cancelling deletes nothing', async () => {
    const calls = mockFetch(() => new Response(null, { status: 204 }));
    await renderItem(makePost(1), true);

    await fireEvent.press(screen.getByRole('button', { name: 'Esborra' }));

    expect(screen.getByRole('alert')).toHaveTextContent(/esborrar/i);
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel·la' }));
    expect(calls).toEqual([]);
    expect(screen.getByRole('button', { name: 'Esborra' })).toBeOnTheScreen();
  });

  it("someone else's post: only «Denunciar», with a flag, and never edit or delete", async () => {
    await renderItem(makePost(1), false);

    const report = screen.getByRole('button', { name: 'Denunciar' });
    expect(hasIcon(report, 'flag')).toBe(true);
    expect(screen.queryByRole('button', { name: 'Edita' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Esborra' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Més accions' })).toBeNull();
  });
});
