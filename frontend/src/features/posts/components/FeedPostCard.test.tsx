import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { EVENT_ID, makePost } from '../../../../__mocks__/posts';
import i18n from '../../../shared/i18n';
import { saveTokens } from '../../auth/tokenStorage';
import { formatEventDateTime } from '../../events/formatEvent';
import type { Post } from '../api/posts';
import { FeedPostCard } from './FeedPostCard';

interface RenderOverrides {
  own?: boolean | undefined;
  onOpenEvent?: jest.Mock;
  onToggleLike?: jest.Mock;
  onOpenComments?: jest.Mock;
  likeDisabled?: boolean;
}

// SecureStore is native: an in-memory store stands in for the device keychain.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

let client: QueryClient;

beforeEach(async () => {
  client = new QueryClient();
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
});

/** Records every request and answers with `respond`. */
function mockFetch(respond: () => Response) {
  const calls: { method: string; pathname: string; body: unknown }[] = [];
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const text = await request.text();
    calls.push({
      method: request.method,
      pathname: new URL(request.url).pathname,
      body: text ? JSON.parse(text) : undefined,
    });
    return respond();
  });
  return calls;
}

async function renderCard(post: Post, overrides: RenderOverrides = {}) {
  const onOpenEvent = overrides.onOpenEvent ?? jest.fn();
  const onToggleLike = overrides.onToggleLike ?? jest.fn();
  const onOpenComments = overrides.onOpenComments ?? jest.fn();

  await render(
    <QueryClientProvider client={client}>
      <FeedPostCard
        post={post}
        own={'own' in overrides ? overrides.own : false}
        onOpenEvent={onOpenEvent}
        onToggleLike={onToggleLike}
        onOpenComments={onOpenComments}
        likeDisabled={overrides.likeDisabled}
      />
    </QueryClientProvider>,
  );

  return { onOpenEvent, onToggleLike, onOpenComments };
}

afterEach(() => {
  client.clear();
  jest.restoreAllMocks();
});

describe('FeedPostCard (TG-860)', () => {
  it('shows the author, formatted date, plain text and no edited label by default', async () => {
    const post = makePost(1);
    await renderCard(post);

    expect(screen.getByRole('button', { name: 'Ana' })).toBeOnTheScreen();
    expect(screen.getByText(formatEventDateTime(post.created_at, i18n.language))).toBeOnTheScreen();
    expect(screen.getByText('Publicació 1')).toBeOnTheScreen();
    expect(screen.queryByText('editada')).toBeNull();
  });

  it('does not make the author name a profile button on own posts', async () => {
    await renderCard(makePost(1), { own: true });

    expect(screen.getByText('Ana')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Ana' })).toBeNull();
  });

  it('uses a generic name when the author has no profile name', async () => {
    const author = { id: '01a1bd9a-0000-7000-8000-00000000c0de', name: null };
    await renderCard(makePost(1, { author }));

    expect(screen.getByText('Usuari/a #00c0de')).toBeOnTheScreen();
  });

  it('shows the edited label when edited_at is set', async () => {
    await renderCard(makePost(1, { edited_at: '2026-11-17T11:00:00Z' }));

    expect(screen.getByText('editada')).toBeOnTheScreen();
  });

  it('renders markup and URLs as plain text, never as links (ADR-0024)', async () => {
    const text = '<b>Hola</b> https://example.com';
    await renderCard(makePost(1, { text }));

    expect(screen.getByText(text)).toBeOnTheScreen();
    expect(screen.queryAllByRole('link')).toHaveLength(0);
  });

  describe('photo aspect ratio', () => {
    it('renders the photo with 4:3 default ratio and updates it on native load', async () => {
      await renderCard(makePost(1, { image_url: '/media/posts/a.jpg' }));

      const photo = () => screen.getByLabelText('Foto de la publicació de Ana');
      expect(photo().props.source).toEqual({ uri: 'http://api.test/media/posts/a.jpg' });
      expect(StyleSheet.flatten(photo().props.style).aspectRatio).toBe(4 / 3);

      await fireEvent(photo(), 'load', { nativeEvent: { source: { width: 800, height: 400 } } });
      expect(StyleSheet.flatten(photo().props.style).aspectRatio).toBe(2);
    });

    it('updates aspect ratio from naturalWidth/naturalHeight on web load', async () => {
      await renderCard(makePost(1, { image_url: '/media/posts/a.jpg' }));
      const photo = () => screen.getByLabelText('Foto de la publicació de Ana');

      await fireEvent(photo(), 'load', {
        nativeEvent: { target: { naturalWidth: 600, naturalHeight: 600 } },
      });
      expect(StyleSheet.flatten(photo().props.style).aspectRatio).toBe(1);
    });

    it.each([
      ['zero width (native)', { source: { width: 0, height: 400 } }],
      ['zero height (native)', { source: { width: 800, height: 0 } }],
      ['zero width (web)', { target: { naturalWidth: 0, naturalHeight: 600 } }],
      ['zero height (web)', { target: { naturalWidth: 600, naturalHeight: 0 } }],
      ['missing dimensions', {}],
    ])('keeps default 4:3 ratio on load with %s', async (_label, nativeEvent) => {
      await renderCard(makePost(1, { image_url: '/media/posts/a.jpg' }));
      const photo = () => screen.getByLabelText('Foto de la publicació de Ana');

      await fireEvent(photo(), 'load', { nativeEvent });

      expect(StyleSheet.flatten(photo().props.style).aspectRatio).toBe(4 / 3);
    });

    it('does not render a photo when image_url is external', async () => {
      await renderCard(makePost(1, { image_url: 'https://evil.test/a.jpg' }));

      expect(screen.queryByLabelText(/^Foto de la publicació/)).toBeNull();
    });
  });

  describe('event tag', () => {
    it('shows an accessible event button and calls onOpenEvent with the event id', async () => {
      const post = makePost(1, { event: { id: EVENT_ID, title: 'Perseids 2026' } });
      const { onOpenEvent } = await renderCard(post);

      const tag = screen.getByRole('button', { name: 'Perseids 2026' });
      expect(tag.props.accessibilityHint).toBe("Obre l'esdeveniment Perseids 2026");

      await fireEvent.press(tag);

      expect(onOpenEvent).toHaveBeenCalledWith(EVENT_ID);
    });

    it('does not render any event tag when post.event is null', async () => {
      await renderCard(makePost(1, { event: null }));

      expect(screen.queryByRole('button', { name: /Perseids/ })).toBeNull();
    });
  });

  describe('likes and comments on approved posts', () => {
    it('shows exact accessible labels, state and counts for like and comments buttons', async () => {
      const post = makePost(1, { likes_count: 3, liked_by_me: false, comments_count: 4 });
      const { onToggleLike, onOpenComments } = await renderCard(post);

      const likeButton = screen.getByRole('button', { name: "Fes m'agrada, 3 m'agrada" });
      expect(likeButton.props['aria-pressed']).toBe(false);
      // The label already changes with the state: no `selected` (accessibilitat.md, TG-666).
      expect(likeButton.props.accessibilityState).toEqual({ disabled: false });
      expect(likeButton).toHaveTextContent(/3/);

      await fireEvent.press(likeButton);
      expect(onToggleLike).toHaveBeenCalledWith(post);

      const commentsButton = screen.getByRole('button', { name: 'Comentaris (4)' });
      expect(commentsButton.props.accessibilityHint).toBe('Obre els comentaris de la publicació');
      expect(commentsButton).toHaveTextContent(/4/);

      await fireEvent.press(commentsButton);
      expect(onOpenComments).toHaveBeenCalledWith(post);
    });

    it('shows like button as selected and pressed when already liked', async () => {
      const post = makePost(1, { likes_count: 7, liked_by_me: true });
      await renderCard(post);

      const likeButton = screen.getByRole('button', { name: "Treu el m'agrada, 7 m'agrada" });
      expect(likeButton.props['aria-pressed']).toBe(true);
      expect(likeButton.props.accessibilityState).toEqual({ disabled: false });
      expect(likeButton).toHaveTextContent(/7/);
    });

    it('disables the like button when likeDisabled is true', async () => {
      const post = makePost(1, { likes_count: 1, liked_by_me: false });
      const { onToggleLike } = await renderCard(post, { likeDisabled: true });

      const likeButton = screen.getByRole('button', { name: "Fes m'agrada, 1 m'agrada" });
      expect(likeButton.props.accessibilityState).toEqual({ disabled: true });
      expect(likeButton).toBeDisabled();

      await fireEvent.press(likeButton);
      expect(onToggleLike).not.toHaveBeenCalled();
    });
  });

  describe('moderation states', () => {
    it.each([
      ['pending', "S'està avaluant"],
      ['in_review', 'En revisió'],
      ['rejected', 'Rebutjat'],
    ] as const)(
      'hides like and comment buttons and shows ModerationNote for own %s post',
      async (status, label) => {
        const post = makePost(1, { moderation_status: status });
        await renderCard(post, { own: true });

        expect(screen.getByText(label)).toBeOnTheScreen();
        expect(screen.queryByRole('button', { name: /m'agrada/i })).toBeNull();
        expect(screen.queryByRole('button', { name: /Comentaris/i })).toBeNull();
      },
    );

    it('shows pending_revision text and ModerationNote only to the author', async () => {
      const post = makePost(1, {
        text: 'Text publicat',
        pending_revision: { text: 'Text revisat', status: 'in_review' },
      });

      const { unmount } = await render(
        <QueryClientProvider client={client}>
          <FeedPostCard
            post={post}
            own
            onOpenEvent={jest.fn()}
            onToggleLike={jest.fn()}
            onOpenComments={jest.fn()}
          />
        </QueryClientProvider>,
      );
      expect(screen.getByText('Text revisat')).toBeOnTheScreen();
      expect(screen.getByText('En revisió')).toBeOnTheScreen();
      await unmount();

      await renderCard(post, { own: false });
      expect(screen.getByText('Text publicat')).toBeOnTheScreen();
      expect(screen.queryByText('Text revisat')).toBeNull();
      expect(screen.queryByText('En revisió')).toBeNull();
    });

    it('hides ModerationNote and pending_revision when own is undefined or false', async () => {
      const post = makePost(1, {
        text: 'Text aprovat',
        moderation_status: 'in_review',
        pending_revision: { text: 'Borrador', status: 'in_review' },
      });

      await renderCard(post, { own: undefined });

      expect(screen.getByText('Text aprovat')).toBeOnTheScreen();
      expect(screen.queryByText('Borrador')).toBeNull();
      expect(screen.queryByText('En revisió')).toBeNull();
    });
  });
});

describe('FeedPostCard actions on a post (TG-860, task #910)', () => {
  const button = (name: string) => screen.queryByRole('button', { name });

  it('offers edit and delete on an own post, and no report', async () => {
    await renderCard(makePost(1), { own: true });

    expect(button('Edita')).toBeOnTheScreen();
    expect(button('Esborra')).toBeOnTheScreen();
    expect(button('Més accions')).toBeNull();
  });

  it('offers only the report on a post of someone else', async () => {
    await renderCard(makePost(1), { own: false });

    expect(button('Més accions')).toBeOnTheScreen();
    expect(button('Edita')).toBeNull();
    expect(button('Esborra')).toBeNull();
  });

  it('offers no action while the owner is not known', async () => {
    await renderCard(makePost(1), { own: undefined });

    expect(button('Més accions')).toBeNull();
    expect(button('Edita')).toBeNull();
    expect(button('Esborra')).toBeNull();
  });

  it('does not offer the edit of a rejected post, only its delete', async () => {
    await renderCard(makePost(1, { moderation_status: 'rejected' }), { own: true });

    expect(button('Edita')).toBeNull();
    expect(button('Esborra')).toBeOnTheScreen();
  });

  it('edits the text in place and leaves the form once saved', async () => {
    const calls = mockFetch(() => jsonResponse(makePost(1, { text: 'Text nou' })));
    await renderCard(makePost(1), { own: true });

    await fireEvent.press(screen.getByRole('button', { name: 'Edita' }));
    const field = screen.getByLabelText('La teva publicació');
    expect(field.props.value).toBe('Publicació 1');
    await fireEvent.changeText(field, 'Text nou');
    await fireEvent.press(screen.getByRole('button', { name: 'Desa' }));

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Desa' })).toBeNull());
    expect(calls[0]).toMatchObject({ method: 'PATCH', body: { text: 'Text nou' } });
  });

  it('leaves the form without saving on cancel', async () => {
    const calls = mockFetch(() => jsonResponse(makePost(1)));
    await renderCard(makePost(1), { own: true });

    await fireEvent.press(screen.getByRole('button', { name: 'Edita' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel·la' }));

    expect(screen.getByText('Publicació 1')).toBeOnTheScreen();
    expect(screen.queryByLabelText('La teva publicació')).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it('asks before deleting and deletes only after the confirmation', async () => {
    const calls = mockFetch(() => new Response(null, { status: 204 }));
    const post = makePost(1);
    await renderCard(post, { own: true });

    await fireEvent.press(screen.getByRole('button', { name: 'Esborra' }));
    expect(screen.getByRole('alert')).toBeOnTheScreen();
    expect(calls).toHaveLength(0);

    await fireEvent.press(screen.getByRole('button', { name: 'Esborra' }));

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toMatchObject({ method: 'DELETE', pathname: `/api/posts/${post.id}` });
  });

  it('keeps the post and says why when the delete fails', async () => {
    mockFetch(() => problemResponse(403, 'POST_FORBIDDEN'));
    await renderCard(makePost(1), { own: true });

    await fireEvent.press(screen.getByRole('button', { name: 'Esborra' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Esborra' }));

    expect(await screen.findByText(i18n.t('errors.POST_FORBIDDEN'))).toBeOnTheScreen();
    expect(screen.getByText('Publicació 1')).toBeOnTheScreen();
  });
});
