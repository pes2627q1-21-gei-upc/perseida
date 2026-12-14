import { fireEvent, render, screen } from '@testing-library/react-native';

import { EVENT_ID, makePost } from '../../../../__mocks__/posts';
import i18n from '../../../shared/i18n';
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

async function renderCard(post: Post, overrides: RenderOverrides = {}) {
  const onOpenEvent = overrides.onOpenEvent ?? jest.fn();
  const onToggleLike = overrides.onToggleLike ?? jest.fn();
  const onOpenComments = overrides.onOpenComments ?? jest.fn();

  await render(
    <FeedPostCard
      post={post}
      own={overrides.own ?? false}
      onOpenEvent={onOpenEvent}
      onToggleLike={onToggleLike}
      onOpenComments={onOpenComments}
      likeDisabled={overrides.likeDisabled}
    />,
  );

  return { onOpenEvent, onToggleLike, onOpenComments };
}

afterEach(() => {
  jest.restoreAllMocks();
});

describe('FeedPostCard (TG-860)', () => {
  it('shows the author, formatted date, plain text and no edited label by default', async () => {
    const post = makePost(1);
    await renderCard(post);

    expect(screen.getByText('Ana')).toBeOnTheScreen();
    expect(screen.getByText(formatEventDateTime(post.created_at, i18n.language))).toBeOnTheScreen();
    expect(screen.getByText('Publicació 1')).toBeOnTheScreen();
    expect(screen.queryByText('editada')).toBeNull();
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

  it('renders the photo when image_url is a valid API media path and hides invalid URLs', async () => {
    await renderCard(makePost(1, { image_url: '/media/posts/a.jpg' }));

    const photo = screen.getByLabelText('Foto de la publicació de Ana');
    expect(photo.props.source).toEqual({ uri: 'http://api.test/media/posts/a.jpg' });
  });

  it('does not render a photo when image_url is external', async () => {
    await renderCard(makePost(1, { image_url: 'https://evil.test/a.jpg' }));

    expect(screen.queryByLabelText(/^Foto de la publicació/)).toBeNull();
  });

  describe('event tag', () => {
    it('shows an accessible event button and calls onOpenEvent with the event id', async () => {
      const post = makePost(1, { event: { id: EVENT_ID, title: 'Perseids 2026' } });
      const { onOpenEvent } = await renderCard(post);

      const tag = screen.getByRole('button', { name: /Perseids 2026/ });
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
    it('shows like button with aria-pressed=false and count, calling onToggleLike', async () => {
      const post = makePost(1, { likes_count: 3, liked_by_me: false, comments_count: 4 });
      const { onToggleLike, onOpenComments } = await renderCard(post);

      const likeButton = screen.getByRole('button', { name: /Fes m'agrada/ });
      expect(likeButton.props['aria-pressed']).toBe(false);
      expect(likeButton).toHaveTextContent(/3/);

      await fireEvent.press(likeButton);
      expect(onToggleLike).toHaveBeenCalledWith(post);

      const commentsButton = screen.getByRole('button', { name: /Comentaris/ });
      expect(commentsButton).toHaveTextContent(/4/);

      await fireEvent.press(commentsButton);
      expect(onOpenComments).toHaveBeenCalledWith(post);
    });

    it('shows like button with aria-pressed=true when already liked', async () => {
      const post = makePost(1, { likes_count: 7, liked_by_me: true });
      await renderCard(post);

      const likeButton = screen.getByRole('button', { name: /Treu el m'agrada/ });
      expect(likeButton.props['aria-pressed']).toBe(true);
      expect(likeButton).toHaveTextContent(/7/);
    });

    it('disables the like button when likeDisabled is true', async () => {
      const post = makePost(1, { likes_count: 1, liked_by_me: false });
      const { onToggleLike } = await renderCard(post, { likeDisabled: true });

      const likeButton = screen.getByRole('button', { name: /Fes m'agrada/ });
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
        <FeedPostCard
          post={post}
          own
          onOpenEvent={jest.fn()}
          onToggleLike={jest.fn()}
          onOpenComments={jest.fn()}
        />,
      );
      expect(screen.getByText('Text revisat')).toBeOnTheScreen();
      expect(screen.getByText('En revisió')).toBeOnTheScreen();
      await unmount();

      await renderCard(post, { own: false });
      expect(screen.getByText('Text publicat')).toBeOnTheScreen();
      expect(screen.queryByText('Text revisat')).toBeNull();
      expect(screen.queryByText('En revisió')).toBeNull();
    });
  });
});
