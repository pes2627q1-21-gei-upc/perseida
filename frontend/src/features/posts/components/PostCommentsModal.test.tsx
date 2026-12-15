import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { commentPage, makeComment, makePost } from '../../../../__mocks__/posts';
import i18n from '../../../shared/i18n';
import { saveTokens } from '../../auth/tokenStorage';
import { formatEventDateTime } from '../../events/formatEvent';
import { PostCommentsModal } from './PostCommentsModal';

// SecureStore is native: an in-memory store stands in for the device keychain.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

const POST_ID = makePost(1).id;
const OWN_USER_ID = '01a1bd9a-0000-7000-8000-0000000000aa';
const OTHER_USER_ID = '01a1bd9a-0000-7000-8000-0000000000bb';

let client: QueryClient;

interface Call {
  method: string;
  url: URL;
  body: unknown;
}

function mockFetch(respond: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const text = await request.text();
    const call: Call = {
      method: request.method,
      url: new URL(request.url),
      body: text ? JSON.parse(text) : undefined,
    };
    calls.push(call);
    return respond(call);
  });
  return calls;
}

async function renderModal(
  postId: string | null,
  currentUserId: string | undefined = OWN_USER_ID,
  onClose = jest.fn(),
) {
  const utils = await render(
    <QueryClientProvider client={client}>
      <PostCommentsModal postId={postId} currentUserId={currentUserId} onClose={onClose} />
    </QueryClientProvider>,
  );
  return { ...utils, onClose };
}

beforeEach(async () => {
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
});

afterEach(() => {
  client.clear();
  jest.restoreAllMocks();
});

describe('PostCommentsModal (TG-860)', () => {
  it('lets a tap on a button work while the keyboard is open', async () => {
    mockFetch(() => jsonResponse(commentPage([])));
    const { toJSON } = await renderModal(POST_ID);

    expect(JSON.stringify(toJSON())).toContain('"keyboardShouldPersistTaps":"handled"');
  });

  it('returns null without mounting the modal when postId is null (TG-671)', async () => {
    const calls = mockFetch(() => jsonResponse(commentPage([])));
    await renderModal(null);

    expect(screen.toJSON()).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it('shows the loading state without the empty state while comments are being fetched', async () => {
    mockFetch(() => new Promise<Response>(() => {}));
    await renderModal(POST_ID);

    expect(screen.getByText('Comentaris')).toBeOnTheScreen();
    expect(screen.getByText('Carregant els comentaris...')).toBeOnTheScreen();
    expect(screen.queryByText('Encara no hi ha comentaris. Escriu el primer!')).toBeNull();
  });

  it('shows the empty state when there are no comments', async () => {
    mockFetch(() => jsonResponse(commentPage([])));
    await renderModal(POST_ID);

    expect(
      await screen.findByText('Encara no hi ha comentaris. Escriu el primer!'),
    ).toBeOnTheScreen();
  });

  it('shows an error with a retry button on retryable failure and reloads on press', async () => {
    let attempts = 0;
    const comment = makeComment(1, { post_id: POST_ID, text: 'Després del reintent' });
    mockFetch(() => {
      attempts += 1;
      // usePostComments retries transient errors once (attempts 1 and 2 fail), then manual retry succeeds.
      if (attempts <= 2) return problemResponse(503, 'INTERNAL_ERROR');
      return jsonResponse(commentPage([comment]));
    });
    await renderModal(POST_ID);

    const retry = await screen.findByRole('button', { name: 'Torna-ho a provar' });
    expect(screen.queryByText('Encara no hi ha comentaris. Escriu el primer!')).toBeNull();
    await fireEvent.press(retry);

    expect(await screen.findByText('Després del reintent')).toBeOnTheScreen();
  });

  it('hides the retry button when loading comments fails with a non-retryable error', async () => {
    mockFetch(() => problemResponse(404, 'POST_NOT_FOUND'));
    await renderModal(POST_ID);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Aquesta publicació ja no existeix.',
    );
    expect(screen.queryByRole('button', { name: 'Torna-ho a provar' })).toBeNull();
    expect(screen.queryByText('Encara no hi ha comentaris. Escriu el primer!')).toBeNull();
  });

  it('lists comments with author, date and plain text, and loads the next page', async () => {
    const comment1 = makeComment(1, { post_id: POST_ID, text: 'Primer comentari' });
    const comment2 = makeComment(2, { post_id: POST_ID, text: 'Segon comentari' });
    const calls = mockFetch(({ url }) =>
      url.searchParams.get('cursor') === 'c2'
        ? jsonResponse(commentPage([comment2], null))
        : jsonResponse(commentPage([comment1], 'c2')),
    );
    await renderModal(POST_ID);

    expect(await screen.findByText('Primer comentari')).toBeOnTheScreen();
    expect(screen.queryByText('Encara no hi ha comentaris. Escriu el primer!')).toBeNull();
    expect(screen.getByText('Ana')).toBeOnTheScreen();
    expect(
      screen.getByText(formatEventDateTime(comment1.created_at, i18n.language)),
    ).toBeOnTheScreen();

    const more = screen.getByRole('button', { name: "Carrega'n més" });
    await fireEvent.press(more);

    expect(await screen.findByText('Segon comentari')).toBeOnTheScreen();
    expect(calls.some((call) => call.url.searchParams.get('cursor') === 'c2')).toBe(true);
    expect(screen.queryByRole('button', { name: "Carrega'n més" })).toBeNull();
  });

  it('creates a valid comment, updates counter accessibilityLabel, and clears the input', async () => {
    const created = makeComment(3, { post_id: POST_ID, text: 'Gran observació!' });
    const calls = mockFetch(({ method }) =>
      method === 'POST' ? jsonResponse(created, 201) : jsonResponse(commentPage([created])),
    );
    await renderModal(POST_ID);
    const input = await screen.findByLabelText('El teu comentari');

    expect(input.props.placeholder).toBe('Escriu un comentari...');
    expect(screen.getByText('0/500')).toBeOnTheScreen();
    expect(screen.getByLabelText('0 de 500 caràcters')).toBeOnTheScreen();
    const send = screen.getByRole('button', { name: 'Envia' });
    expect(send).toBeDisabled();

    await fireEvent(input, 'focus');
    await fireEvent.changeText(input, 'Gran observació!');
    expect(screen.getByText('16/500')).toBeOnTheScreen();
    expect(screen.getByLabelText('16 de 500 caràcters')).toBeOnTheScreen();
    expect(send).not.toBeDisabled();

    await fireEvent(input, 'blur');
    await fireEvent.press(send);

    await waitFor(() =>
      expect(calls.find((call) => call.method === 'POST')).toMatchObject({
        method: 'POST',
        body: { text: 'Gran observació!' },
      }),
    );
    await waitFor(() => expect(screen.getByLabelText('El teu comentari').props.value).toBe(''));
  });

  it('accepts a comment of exactly 500 characters (exact boundary)', async () => {
    const exactText = 'a'.repeat(500);
    const created = makeComment(4, { post_id: POST_ID, text: exactText });
    const calls = mockFetch(({ method }) =>
      method === 'POST' ? jsonResponse(created, 201) : jsonResponse(commentPage([])),
    );
    await renderModal(POST_ID);
    const input = await screen.findByLabelText('El teu comentari');
    const send = screen.getByRole('button', { name: 'Envia' });

    await fireEvent.changeText(input, exactText);
    expect(screen.getByText('500/500')).toBeOnTheScreen();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(send).not.toBeDisabled();

    await fireEvent.press(send);

    await waitFor(() =>
      expect(calls.find((call) => call.method === 'POST')).toMatchObject({
        method: 'POST',
        body: { text: exactText },
      }),
    );
  });

  it('rejects empty/whitespace and over-500-char comments without sending', async () => {
    const calls = mockFetch(() => jsonResponse(commentPage([])));
    await renderModal(POST_ID);
    const input = await screen.findByLabelText('El teu comentari');
    const send = screen.getByRole('button', { name: 'Envia' });

    await fireEvent.changeText(input, '   ');
    expect(send).toBeDisabled();

    await fireEvent.changeText(input, 'a'.repeat(501));
    expect(screen.getByText('El comentari pot tenir com a màxim 500 caràcters.')).toBeOnTheScreen();
    expect(send).toBeDisabled();

    await fireEvent.press(send);
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(0);
  });

  it('reads the text error in the hint of the field when the server rejects the text', async () => {
    mockFetch(({ method }) =>
      method === 'POST'
        ? problemResponse(422, 'COMMENT_TEXT_TOO_LONG')
        : jsonResponse(commentPage([])),
    );
    await renderModal(POST_ID);
    const input = await screen.findByLabelText('El teu comentari');

    await fireEvent.changeText(input, 'Hola cel');
    await fireEvent.press(screen.getByRole('button', { name: 'Envia' }));

    const message = 'El comentari pot tenir com a màxim 500 caràcters.';
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByLabelText('El teu comentari').props.accessibilityHint).toContain(message);
    expect(screen.getByLabelText('El teu comentari').props.value).toBe('Hola cel');
  });

  it('shows a translated error when creating a comment fails and clears it on edit', async () => {
    mockFetch(({ method }) =>
      method === 'POST' ? problemResponse(404, 'POST_NOT_FOUND') : jsonResponse(commentPage([])),
    );
    await renderModal(POST_ID);
    const input = await screen.findByLabelText('El teu comentari');

    await fireEvent.changeText(input, 'Hola cel');
    await fireEvent.press(screen.getByRole('button', { name: 'Envia' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Aquesta publicació ja no existeix.',
    );

    await fireEvent.changeText(input, 'Hola cel editat');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows the delete button only for own comments, asks confirmation, and deletes on confirm', async () => {
    const ownComment = makeComment(1, {
      post_id: POST_ID,
      author: { id: OWN_USER_ID, name: 'Ana' },
      text: 'Comentari propi',
    });
    const otherComment = makeComment(2, {
      post_id: POST_ID,
      author: { id: OTHER_USER_ID, name: 'Marc' },
      text: 'Comentari aliè',
    });
    const calls = mockFetch(({ method }) =>
      method === 'DELETE'
        ? new Response(null, { status: 204 })
        : jsonResponse(commentPage([ownComment, otherComment])),
    );
    await renderModal(POST_ID, OWN_USER_ID);

    expect(await screen.findByText('Comentari propi')).toBeOnTheScreen();
    expect(screen.getByText('Comentari aliè')).toBeOnTheScreen();

    const deleteButtons = screen.getAllByRole('button', { name: 'Esborra el comentari' });
    expect(deleteButtons).toHaveLength(1);

    await fireEvent.press(deleteButtons[0]);

    const dialog = screen.getByTestId('confirm-dialog');
    expect(
      within(dialog).getByText('Vols esborrar aquest comentari? No es pot desfer.'),
    ).toBeOnTheScreen();
    expect(calls.filter((call) => call.method === 'DELETE')).toHaveLength(0);

    await fireEvent.press(within(dialog).getByRole('button', { name: /^Esborra/ }));

    await waitFor(() =>
      expect(calls.find((call) => call.method === 'DELETE')?.url.pathname).toBe(
        `/api/posts/${POST_ID}/comments/${ownComment.id}`,
      ),
    );
    await waitFor(() =>
      expect(screen.queryByText('Vols esborrar aquest comentari? No es pot desfer.')).toBeNull(),
    );
  });

  it('closes the confirmation dialog without deleting when cancelled', async () => {
    const ownComment = makeComment(1, {
      post_id: POST_ID,
      author: { id: OWN_USER_ID, name: 'Ana' },
      text: 'Comentari propi',
    });
    const calls = mockFetch(({ method }) =>
      method === 'DELETE'
        ? new Response(null, { status: 204 })
        : jsonResponse(commentPage([ownComment])),
    );
    await renderModal(POST_ID, OWN_USER_ID);

    await fireEvent.press(await screen.findByRole('button', { name: 'Esborra el comentari' }));

    const dialog = screen.getByTestId('confirm-dialog');
    expect(
      within(dialog).getByText('Vols esborrar aquest comentari? No es pot desfer.'),
    ).toBeOnTheScreen();
    expect(calls.filter((call) => call.method === 'DELETE')).toHaveLength(0);

    await fireEvent.press(within(dialog).getByRole('button', { name: 'Cancel·la' }));

    expect(screen.queryByText('Vols esborrar aquest comentari? No es pot desfer.')).toBeNull();
    expect(calls.filter((call) => call.method === 'DELETE')).toHaveLength(0);
  });

  it('shows a translated error alert when deleting a comment fails and clears it when typing', async () => {
    const ownComment = makeComment(1, {
      post_id: POST_ID,
      author: { id: OWN_USER_ID, name: 'Ana' },
      text: 'Comentari propi',
    });
    mockFetch(({ method }) =>
      method === 'DELETE'
        ? problemResponse(403, 'COMMENT_FORBIDDEN')
        : jsonResponse(commentPage([ownComment])),
    );
    await renderModal(POST_ID, OWN_USER_ID);

    await fireEvent.press(await screen.findByRole('button', { name: 'Esborra el comentari' }));

    const dialog = screen.getByTestId('confirm-dialog');
    await fireEvent.press(within(dialog).getByRole('button', { name: /^Esborra/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Només qui ha escrit aquest comentari el pot esborrar.',
    );

    await fireEvent.changeText(screen.getByLabelText('El teu comentari'), 'Nou intent');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('calls onClose from the accessible escape action and Modal onRequestClose (TG-940)', async () => {
    mockFetch(() => jsonResponse(commentPage([])));
    const { onClose } = await renderModal(POST_ID);

    act(() => {
      (
        screen.getByTestId('feed-comments-sheet').props.onAccessibilityAction as (
          event: unknown,
        ) => void
      )({
        nativeEvent: { actionName: 'escape' },
      });
    });
    expect(onClose).toHaveBeenCalledTimes(1);

    expect(screen.root).not.toBeNull();
    if (screen.root) await fireEvent(screen.root, 'requestClose');
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
