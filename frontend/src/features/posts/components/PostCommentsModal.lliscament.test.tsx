import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { GestureResponderEvent, PanResponderGestureState } from 'react-native';
import { PanResponder } from 'react-native';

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
const HEADER = 'feed-sheet-header';
const BACKDROP = 'feed-sheet-backdrop';
const LIST = 'feed-comments-list';
const SWIPE_DISTANCE = 240;

// On a wide screen the sheet is a card: the swipe to dismiss does not apply.
const mockWide = { wide: false };
jest.mock('../../events/useIsWide', () => ({ useIsWide: () => mockWide.wide }));

let client: QueryClient;
let createPanResponder: jest.SpyInstance;

function mockFetch() {
  jest.spyOn(globalThis, 'fetch').mockImplementation(async () => jsonResponse(commentPage([])));
}

async function renderModal(onClose = jest.fn()) {
  const utils = await render(
    <QueryClientProvider client={client}>
      <PostCommentsModal postId={POST_ID} currentUserId={OWN_USER_ID} onClose={onClose} />
    </QueryClientProvider>,
  );
  return { onClose, unmount: utils.unmount };
}

// The swipe decision is PanResponder's config: the test reads it and feeds it the drag, so it
// does not depend on how PanResponder turns native touches into a gesture state.
const EVENT = {} as GestureResponderEvent;
function gesture(dy: number) {
  return { dx: 0, dy } as PanResponderGestureState;
}
function panConfig() {
  const config = createPanResponder.mock.calls.at(-1)?.[0];
  if (!config) throw new Error('the sheet did not create a PanResponder');
  return config;
}
function claimsDrag(distance: number): boolean {
  return panConfig().onMoveShouldSetPanResponder?.(EVENT, gesture(distance)) ?? false;
}
function releaseDrag(distance: number) {
  panConfig().onPanResponderRelease(EVENT, gesture(distance));
}

async function scrollList(y: number) {
  await act(async () => {
    fireEvent.scroll(screen.getByTestId(LIST), {
      nativeEvent: { contentOffset: { x: 0, y }, contentSize: { width: 300, height: 2000 } },
    });
  });
}

beforeEach(async () => {
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  mockFetch();
  createPanResponder = jest.spyOn(PanResponder, 'create');
});

afterEach(() => {
  client.clear();
  jest.restoreAllMocks();
});

describe('PostCommentsModal swipe to dismiss (TG-940)', () => {
  afterEach(() => {
    mockWide.wide = false;
  });

  it('does not attach the swipe to the card on a wide screen', async () => {
    mockWide.wide = true;
    await renderModal();

    expect(screen.getByTestId(SHEET).props.onMoveShouldSetResponder).toBeUndefined();
  });

  it('claims a deliberate downward drag while the list is at the top', async () => {
    await renderModal();

    expect(claimsDrag(SWIPE_DISTANCE)).toBe(true);
  });

  it('closes when the sheet is dragged down with the list at the top', async () => {
    const { onClose } = await renderModal();

    releaseDrag(SWIPE_DISTANCE);

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not claim the drag when the list is scrolled, so the drag scrolls it', async () => {
    await renderModal();
    await scrollList(120);

    expect(claimsDrag(SWIPE_DISTANCE)).toBe(false);
  });

  it('does not close when the list is scrolled, even on a long drag', async () => {
    const { onClose } = await renderModal();
    await scrollList(120);

    releaseDrag(SWIPE_DISTANCE);

    expect(onClose).not.toHaveBeenCalled();
  });

  it('does not claim or close on a small drag that is not a deliberate swipe', async () => {
    const { onClose } = await renderModal();

    expect(claimsDrag(8)).toBe(false);
    releaseDrag(8);

    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('PostCommentsModal accessible close (TG-940)', () => {
  it('closes with the accessible escape action of the sheet (screen readers)', async () => {
    const { onClose } = await renderModal();
    const header = screen.getByTestId(HEADER);

    await act(async () => {
      (header.props.onAccessibilityAction as (event: unknown) => void)({
        nativeEvent: { actionName: 'escape' },
      });
    });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('hides the dimmed area from screen readers: the escape action is its alternative', async () => {
    await renderModal();

    expect(screen.queryByTestId(BACKDROP)).toBeNull();
  });

  it('closes when the dimmed area outside the sheet is tapped on a narrow screen', async () => {
    const { onClose } = await renderModal();

    // The dimmed area is hidden from screen readers (the sheet is the modal view): the escape
    // action covers them. Sighted users tap it, so the test reaches it as a user would.
    await fireEvent.press(screen.getByTestId(BACKDROP, { includeHiddenElements: true }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not close when the sheet itself is tapped', async () => {
    const { onClose } = await renderModal();

    await fireEvent.press(screen.getByTestId(LIST));

    expect(onClose).not.toHaveBeenCalled();
  });

  it('has no visible close button: the swipe and the escape action replace it', async () => {
    await renderModal();

    expect(screen.queryByRole('button', { name: i18n.t('feed.comments.close') })).toBeNull();
  });
});
