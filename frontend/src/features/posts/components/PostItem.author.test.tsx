import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react-native';

import { EVENT_ID, makePost } from '../../../../__mocks__/posts';
import i18n from '../../../shared/i18n';
import { PostItem } from './PostItem';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));

async function renderItem(post: ReturnType<typeof makePost>, own: boolean) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <PostItem eventId={EVENT_ID} post={post} own={own} />
    </QueryClientProvider>,
  );
}

beforeEach(async () => {
  mockPush.mockClear();
  await i18n.changeLanguage('ca');
});

describe('PostItem: the author is a link to their profile (TG-669 criterion 1)', () => {
  it('links the name of the author of another person to their public profile', async () => {
    const post = makePost(1);

    await renderItem(post, false);
    await fireEvent.press(screen.getByRole('link', { name: 'Ana' }));

    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/users/[id]',
      params: { id: post.author.id },
    });
  });

  it('links an author with no profile name too, under the generic name', async () => {
    const post = makePost(1, {
      author: { id: '01a1bd9a-0000-7000-8000-0000000000aa', name: null },
    });

    await renderItem(post, false);

    expect(screen.getByRole('link', { name: /^Usuari/ })).toBeOnTheScreen();
  });

  it('keeps the name of my own post as plain text: there is no profile to visit', async () => {
    await renderItem(makePost(1), true);

    expect(screen.getByText('Ana')).toBeOnTheScreen();
    expect(screen.queryByRole('link')).toBeNull();
  });
});
