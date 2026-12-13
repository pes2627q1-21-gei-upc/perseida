import type { Post } from './api/posts';

/**
 * The posts as they are after the session votes `postId`, or withdraws its vote with null
 * (TG-67). One vote per event: the photo that had it loses it. Used to show the vote at once,
 * before the server answers.
 */
export function withVote(items: Post[], postId: string | null): Post[] {
  return items.map((post) => {
    if (post.voted_by_me && post.id !== postId)
      return { ...post, voted_by_me: false, votes_count: Math.max(0, post.votes_count - 1) };
    if (!post.voted_by_me && post.id === postId)
      return { ...post, voted_by_me: true, votes_count: post.votes_count + 1 };
    return post;
  });
}
