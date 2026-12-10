import { initialOf as sharedInitialOf } from '../../shared/ui/initialOf';
import { initialOf, previewKind, previewText } from './conversationRow';

describe('previewText of a last message hidden by moderation (TG-740)', () => {
  const t = (key: string, options?: Record<string, unknown>) =>
    options ? `${key} ${JSON.stringify(options)}` : key;
  const sentAt = '2026-11-19T12:00:00Z';

  it('TG-740 says it was hidden instead of its text', () => {
    expect(previewText(t, { preview: '', sentAt, fromMe: false, hidden: true })).toBe(
      'chat.message.hidden',
    );
  });

  it('TG-740 keeps «Tu:» when the hidden message was mine', () => {
    expect(previewText(t, { preview: '', sentAt, fromMe: true, hidden: true })).toBe(
      'directChat.you {"text":"chat.message.hidden"}',
    );
  });
});

describe('initialOf (TG-65)', () => {
  it('is the one of shared/ui, not a copy (TG-62)', () => {
    expect(initialOf).toBe(sharedInitialOf);
  });

  it('is the first letter of the name, in capitals', () => {
    expect(initialOf('laia')).toBe('L');
    expect(initialOf('  àlex Soler ')).toBe('À');
  });

  it('keeps an emoji, made of several code units, whole', () => {
    expect(initialOf('🌙 Lluna')).toBe('🌙');
  });

  it('is «?» when the name is empty', () => {
    expect(initialOf('')).toBe('?');
    expect(initialOf('   ')).toBe('?');
  });
});

describe('previewKind (TG-65)', () => {
  it('is «none» without a last message', () => {
    expect(previewKind(undefined)).toBe('none');
  });

  it('is «mine» when the last message is mine, «theirs» otherwise', () => {
    const sentAt = '2026-11-19T12:00:00Z';
    expect(previewKind({ preview: 'Hola', sentAt, fromMe: true })).toBe('mine');
    expect(previewKind({ preview: 'Hola', sentAt, fromMe: false })).toBe('theirs');
  });
});
