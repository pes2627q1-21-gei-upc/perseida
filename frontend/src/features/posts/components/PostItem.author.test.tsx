import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { EVENT_ID, makePost } from '../../../../__mocks__/posts';
import i18n from '../../../shared/i18n';
import { colors, typography } from '../../../shared/theme';
import { formatEventDateTime } from '../../events/formatEvent';
import { PostItem } from './PostItem';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
const mockOpenUserCard = jest.fn();
jest.mock('../../follows/components/UserQuickCardProvider', () => ({
  useUserQuickCard: () => ({ openUserCard: mockOpenUserCard }),
}));

async function renderItem(post: ReturnType<typeof makePost>, own: boolean) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <PostItem eventId={EVENT_ID} post={post} own={own} />
    </QueryClientProvider>,
  );
}

beforeEach(async () => {
  mockPush.mockClear();
  mockOpenUserCard.mockClear();
  await i18n.changeLanguage('ca');
});

describe('PostItem: the author is a link to their profile (TG-669 criterion 1)', () => {
  it('opens the quick card of the author of another person from their name (TG-62)', async () => {
    const post = makePost(1);

    await renderItem(post, false);
    await fireEvent.press(screen.getByRole('button', { name: 'Ana' }));

    expect(mockOpenUserCard).toHaveBeenCalledWith(
      { id: post.author.id, name: 'Ana' },
      expect.anything(),
    );
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('links an author with no profile name too, under the generic name', async () => {
    const post = makePost(1, {
      author: { id: '01a1bd9a-0000-7000-8000-0000000000aa', name: null },
    });

    await renderItem(post, false);

    expect(screen.getByRole('button', { name: /^Usuari/ })).toBeOnTheScreen();
  });

  it('keeps the name of my own post as plain text: there is no profile to visit', async () => {
    await renderItem(makePost(1), true);

    expect(screen.getByText('Ana')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Ana' })).toBeNull();
  });
});

describe('PostItem: the line of the author, the date and the mark (TG-669)', () => {
  /** The row with the pieces of the line: the closest ancestor of the date that lays them out. */
  function metaRow(date: string) {
    let node = screen.getByText(date).parent;
    while (node && StyleSheet.flatten(node.props.style)?.columnGap === undefined)
      node = node.parent;
    return node as NonNullable<typeof node>;
  }

  it('shows the author strong and in the primary colour, the rest as secondary captions', async () => {
    const post = makePost(1, { edited_at: '2026-11-18T10:00:00Z' });

    await renderItem(post, false);

    const date = formatEventDateTime(post.created_at, 'ca');
    expect(screen.getByText('Ana')).toHaveStyle({
      ...typography.bodyStrong,
      color: colors.dia.text.primary,
    });
    expect(screen.getByText(date)).toHaveStyle({
      ...typography.caption,
      color: colors.dia.text.secondary,
    });
    expect(screen.getByText('editada')).toHaveStyle({
      ...typography.caption,
      color: colors.dia.text.secondary,
    });
  });

  /** How many host Text elements a node holds, empty ones included. */
  function textsIn(node: { type: unknown; children: unknown[] }): number {
    const own = node.type === 'Text' ? 1 : 0;
    return (
      own +
      node.children
        .filter((child): child is typeof node => typeof child === 'object' && child !== null)
        .reduce((total, child) => total + textsIn(child), 0)
    );
  }

  it('shows no mark of its own for a post that was never edited', async () => {
    const post = makePost(1, { edited_at: null });

    await renderItem(post, false);

    const row = metaRow(formatEventDateTime(post.created_at, 'ca'));
    // The author and the date: the missing mark leaves no empty text behind.
    expect(textsIn(row)).toBe(2);
  });
});
