import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import * as ReactNative from 'react-native';
import { StyleSheet, type StyleProp, type TextStyle } from 'react-native';

import { jsonResponse } from '../../../../__mocks__/apod';
import { commentPage, makeComment, makePost } from '../../../../__mocks__/posts';
import { colors } from '../../../shared/theme';
import { saveTokens } from '../../auth/tokenStorage';
import { PostCommentsModal } from './PostCommentsModal';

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
const DELETE = 'Esborra el comentari';

let client: QueryClient;

beforeEach(async () => {
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('light');
  const own = makeComment(1, {
    post_id: POST_ID,
    author: { id: OWN_USER_ID, name: 'Ana' },
    text: 'Comentari propi',
  });
  jest.spyOn(globalThis, 'fetch').mockImplementation(async () => jsonResponse(commentPage([own])));
});

afterEach(() => {
  client.clear();
  jest.restoreAllMocks();
});

// TG-938: deleting an own comment is a compact action in the danger tone (ActionIconButton), as
// deleting a post or an outing.
describe('PostCommentsModal, delete button (TG-938)', () => {
  it('is a button named «Esborra el comentari», in the danger look, that opens the confirmation', async () => {
    await render(
      <QueryClientProvider client={client}>
        <PostCommentsModal postId={POST_ID} currentUserId={OWN_USER_ID} onClose={jest.fn()} />
      </QueryClientProvider>,
    );
    await screen.findByText('Comentari propi');

    const button = screen.getByRole('button', { name: DELETE });
    const label = within(button).getByText(DELETE);
    expect(StyleSheet.flatten(label.props.style as StyleProp<TextStyle>)?.color).toBe(
      colors.dia.state.danger,
    );

    await fireEvent.press(button);

    expect(screen.getByTestId('confirm-dialog')).toBeOnTheScreen();
  });
});
