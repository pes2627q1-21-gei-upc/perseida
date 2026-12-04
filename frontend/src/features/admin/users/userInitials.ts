const LETTER = /^\p{L}/u;

/** First character (a whole code point, so an emoji is never cut in half). */
function firstChar(text: string): string {
  return Array.from(text)[0] ?? '';
}

/**
 * One or two capital letters for the avatar: the first letter of the first two words of the
 * name (words that do not start with a letter are skipped), or the first letter of the email.
 */
export function userInitials(displayName: string | null, email: string): string {
  const letters = (displayName ?? '')
    .split(/\s+/)
    .map(firstChar)
    .filter((char) => LETTER.test(char))
    .slice(0, 2);
  const initials = letters.length > 0 ? letters.join('') : firstChar(email);
  return initials.toLocaleUpperCase();
}
