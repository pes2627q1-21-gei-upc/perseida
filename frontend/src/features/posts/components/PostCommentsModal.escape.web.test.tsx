import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render } from '@testing-library/react-native';
import { Platform } from 'react-native';

import { jsonResponse } from '../../../../__mocks__/apod';
import { commentPage, makePost } from '../../../../__mocks__/posts';
import { saveTokens } from '../../auth/tokenStorage';
import { PostCommentsModal } from './PostCommentsModal';

// TG-940: on the web Escape closes the comments sheet. Kept apart from the swipe tests, which
// run on iOS, so the web document mock does not leak into them.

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

type KeyListener = (event: { key: string }) => void;

describe('PostCommentsModal Escape on the web (TG-940)', () => {
  beforeEach(async () => {
    await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
    jest.spyOn(globalThis, 'fetch').mockImplementation(async () => jsonResponse(commentPage([])));
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('closes with Escape on the web', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    const listeners: { type: string; handler: KeyListener }[] = [];
    const globals = globalThis as unknown as Record<string, unknown>;
    const originalDocument = globals.document;
    globals.document = {
      addEventListener: (type: string, handler: KeyListener) =>
        void listeners.push({ type, handler }),
      removeEventListener: (type: string, handler: KeyListener) => {
        const index = listeners.findIndex((listener) => listener.handler === handler);
        if (index >= 0) listeners.splice(index, 1);
      },
      querySelector: () => null,
    };
    const client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
    const onClose = jest.fn();
    try {
      const { unmount } = await render(
        <QueryClientProvider client={client}>
          <PostCommentsModal postId={POST_ID} currentUserId={OWN_USER_ID} onClose={onClose} />
        </QueryClientProvider>,
      );

      for (const { handler } of listeners) handler({ key: 'Escape' });
      expect(onClose).toHaveBeenCalledTimes(1);

      await act(async () => {
        unmount();
      });
      expect(listeners).toHaveLength(0);
    } finally {
      client.clear();
      globals.document = originalDocument;
    }
  });
});
