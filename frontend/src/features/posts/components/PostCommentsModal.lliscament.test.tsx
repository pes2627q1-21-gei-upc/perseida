import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Platform } from 'react-native';

import { jsonResponse } from '../../../../__mocks__/apod';
import { commentPage, makePost } from '../../../../__mocks__/posts';
import i18n from '../../../shared/i18n';
import { saveTokens } from '../../auth/tokenStorage';
import { PostCommentsModal } from './PostCommentsModal';

// TG-940: els comentaris es tanquen en lliscar cap avall (només amb la llista a dalt),
// amb una acció accessible de la fulla i amb Escape a la web. El botó de tancar desapareix.

// SecureStore is native: an in-memory store stands in for the device keychain.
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
const SHEET = 'feed-comments-sheet';
const LIST = 'feed-comments-list';
const SWIPE_DISTANCE = 240;

let client: QueryClient;

function mockFetch() {
  jest.spyOn(globalThis, 'fetch').mockImplementation(async () => jsonResponse(commentPage([])));
}

async function renderModal(onClose = jest.fn()) {
  await render(
    <QueryClientProvider client={client}>
      <PostCommentsModal postId={POST_ID} currentUserId={OWN_USER_ID} onClose={onClose} />
    </QueryClientProvider>,
  );
  return onClose;
}

// A touch at pageY, the shape PanResponder reads from the native event.
function touchEvent(pageY: number) {
  const touch = { pageX: 0, pageY, locationX: 0, locationY: 0, identifier: 0, timestamp: 0 };
  return {
    ...touch,
    touches: [touch],
    changedTouches: [touch],
    touchHistory: {
      touchBank: [
        {
          touchActive: true,
          startPageX: 0,
          startPageY: 0,
          startTimeStamp: 0,
          currentPageX: 0,
          currentPageY: pageY,
          currentTimeStamp: 100,
          previousPageX: 0,
          previousPageY: 0,
          previousTimeStamp: 0,
        },
      ],
      numberActiveTouches: 1,
      indexOfSingleActiveTouch: 0,
      mostRecentTimeStamp: 100,
    },
  };
}

// Drags the sheet down by `distance` px with a finger, the way PanResponder receives it.
function swipeDown(distance: number) {
  const sheet = screen.getByTestId(SHEET);
  fireEvent(sheet, 'moveShouldSetResponder', touchEvent(0));
  fireEvent(sheet, 'responderGrant', touchEvent(0));
  fireEvent(sheet, 'responderMove', touchEvent(distance));
  fireEvent(sheet, 'responderRelease', touchEvent(distance));
}

function scrollList(y: number) {
  fireEvent.scroll(screen.getByTestId(LIST), {
    nativeEvent: { contentOffset: { x: 0, y }, contentSize: { width: 300, height: 2000 } },
  });
}

beforeEach(async () => {
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  mockFetch();
});

afterEach(() => {
  client.clear();
  jest.restoreAllMocks();
});

describe('PostCommentsModal swipe to dismiss (TG-940)', () => {
  it('closes when the sheet is dragged down with the list at the top', async () => {
    const onClose = await renderModal();

    swipeDown(SWIPE_DISTANCE);

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not close when the list is scrolled, so the drag scrolls it', async () => {
    const onClose = await renderModal();
    scrollList(120);

    swipeDown(SWIPE_DISTANCE);

    expect(onClose).not.toHaveBeenCalled();
  });

  it('does not close on a small drag that is not a deliberate swipe', async () => {
    const onClose = await renderModal();

    swipeDown(8);

    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('PostCommentsModal accessible close (TG-940)', () => {
  it('closes with the accessible escape action of the sheet (screen readers)', async () => {
    const onClose = await renderModal();

    fireEvent(screen.getByTestId(SHEET), 'accessibilityAction', {
      nativeEvent: { actionName: 'escape' },
    });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('has no visible close button: the swipe and the escape action replace it', async () => {
    await renderModal();

    expect(
      screen.queryByRole('button', { name: i18n.t('feed.comments.close') }),
    ).toBeNull();
  });
});

describe('PostCommentsModal Escape on the web (TG-940)', () => {
  it('closes with Escape on the web', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    const listeners: { type: string; handler: (event: { key: string }) => void }[] = [];
    const globals = globalThis as unknown as Record<string, unknown>;
    const originalDocument = globals.document;
    globals.document = {
      addEventListener: (type: string, handler: (event: { key: string }) => void) =>
        void listeners.push({ type, handler }),
      removeEventListener: jest.fn(),
      querySelector: () => null,
    };
    try {
      const onClose = await renderModal();

      for (const { handler } of listeners) handler({ key: 'Escape' });

      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      globals.document = originalDocument;
    }
  });
});
