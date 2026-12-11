import type { TFunction } from 'i18next';

/** Characters of the author id that tell apart two authors without a profile name. */
const TAG_LENGTH = 6;

/**
 * The name of the author of a post or a 24-hour photo. Without a profile name: a generic name
 * plus the end of the id (random in a UUIDv7), never the email, which is personal data.
 */
export function authorName(author: { id: string; name: string | null }, t: TFunction): string {
  return (
    author.name ??
    t('posts.item.anonymous', { tag: author.id.replaceAll('-', '').slice(-TAG_LENGTH) })
  );
}
