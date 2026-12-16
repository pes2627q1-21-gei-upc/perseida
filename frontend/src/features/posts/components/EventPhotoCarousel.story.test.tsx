import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo, StyleSheet } from 'react-native';

import { jsonResponse } from '../../../../__mocks__/apod';
import { EVENT_ID } from '../../../../__mocks__/posts';
import { AppError } from '../../../shared/errors';
import { createStory } from '../../stories/api/stories';
import type { PostImage } from '../api/posts';
import { pickPostImage } from '../postImage';
import { EventPhotoCarousel } from './EventPhotoCarousel';

jest.mock('./PhotoViewerModal', () => ({ PhotoViewerModal: () => null }));
jest.mock('./NewPostModal', () => ({ NewPostModal: () => null }));
jest.mock('../postImage', () => ({
  ...jest.requireActual('../postImage'),
  pickPostImage: jest.fn(),
}));
jest.mock('../../stories/api/stories', () => ({
  ...jest.requireActual('../../stories/api/stories'),
  createStory: jest.fn(),
}));

const pick = jest.mocked(pickPostImage);
const create = jest.mocked(createStory);
const PHOTO: PostImage = { uri: 'file:///saturn.jpg', name: 'saturn.jpg', type: 'image/jpeg' };
const ADD_STORY = 'Publica una història';
const SENT = 'Foto enviada. S’està revisant.';
const TOO_LARGE = 'La imatge pot ocupar com a màxim 5 MB.';

let client: QueryClient;

async function renderCarousel() {
  return render(
    <QueryClientProvider client={client}>
      <EventPhotoCarousel eventId={EVENT_ID} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async () => jsonResponse({ items: [], next_cursor: null }));
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
  pick.mockReset();
  create.mockReset();
  pick.mockResolvedValue({ kind: 'picked', image: PHOTO });
  create.mockResolvedValue({} as never);
});

afterEach(() => {
  client.clear();
  jest.restoreAllMocks();
});

describe('EventPhotoCarousel, publish a story (TG-971)', () => {
  it('TG-971 publishes the picked photo as a story of this event and says it is in review', async () => {
    await renderCarousel();

    await fireEvent.press(screen.getByRole('button', { name: ADD_STORY }));

    await waitFor(() => expect(create).toHaveBeenCalledWith(EVENT_ID, PHOTO));
    expect(await screen.findByText(SENT)).toBeTruthy();
  });

  it('TG-971 says the photo is too large and sends nothing', async () => {
    pick.mockResolvedValue({ kind: 'tooLarge' });
    await renderCarousel();

    await fireEvent.press(screen.getByRole('button', { name: ADD_STORY }));

    expect(await screen.findByText(TOO_LARGE)).toBeTruthy();
    expect(create).not.toHaveBeenCalled();
  });

  it('TG-971 sends nothing when the picker is cancelled', async () => {
    pick.mockResolvedValue({ kind: 'canceled' });
    await renderCarousel();

    await fireEvent.press(screen.getByRole('button', { name: ADD_STORY }));

    await waitFor(() => expect(pick).toHaveBeenCalled());
    expect(create).not.toHaveBeenCalled();
    expect(screen.queryByText(SENT)).toBeNull();
  });

  it('TG-971 shows the server error when the story is refused', async () => {
    create.mockRejectedValue(
      new AppError({ kind: 'http', code: 'IMAGE_TOO_LARGE', retryable: false }),
    );
    await renderCarousel();

    await fireEvent.press(screen.getByRole('button', { name: ADD_STORY }));

    expect(await screen.findByText(TOO_LARGE)).toBeTruthy();
  });
});

describe('EventPhotoCarousel, add button without photos (TG-971)', () => {
  it('TG-971 keeps the add buttons next to the last photo: the list only takes its content, and shrinks to scroll', async () => {
    await renderCarousel();
    await waitFor(() => expect(screen.queryByLabelText('Carregant les publicacions')).toBeNull());

    const style = StyleSheet.flatten(
      screen.getByTestId('event-photo-carousel').props.style as never,
    );
    expect(style.flexGrow).toBe(0);
    expect(style.flexShrink).toBe(1);
  });
});
