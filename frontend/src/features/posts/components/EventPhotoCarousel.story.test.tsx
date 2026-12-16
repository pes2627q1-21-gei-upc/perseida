import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo, StyleSheet } from 'react-native';

import { jsonResponse } from '../../../../__mocks__/apod';
import { EVENT_ID } from '../../../../__mocks__/posts';
import { AppError } from '../../../shared/errors';
import { focusRingShadow, touch } from '../../../shared/theme';
import { colors } from '../../../shared/theme/colors';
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
const ADD_PHOTO = 'Publica en aquest esdeveniment';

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

describe('EventPhotoCarousel, story button details (TG-971)', () => {
  const styleOf = (node: { props: { style?: unknown } }) =>
    StyleSheet.flatten(node.props.style as never) as Record<string, unknown>;

  it('TG-971 gives the story button the size and centring of the add button', async () => {
    await renderCarousel();

    const style = styleOf(screen.getByRole('button', { name: ADD_STORY }));
    expect(style.width).toBe(touch.min);
    expect(style.height).toBe(touch.min);
    expect(style.alignItems).toBe('center');
    expect(style.justifyContent).toBe('center');
  });

  it('TG-971 shows the focus ring on the story button only, and blur removes it', async () => {
    await renderCarousel();
    const ring = focusRingShadow(colors.dia.focusRing);
    const story = screen.getByRole('button', { name: ADD_STORY });
    const add = screen.getByRole('button', { name: ADD_PHOTO });
    expect(styleOf(story).boxShadow).toBeUndefined();

    await fireEvent(story, 'focus');
    expect(styleOf(story).boxShadow).toBe(ring);
    expect(styleOf(add).boxShadow).toBeUndefined();

    await fireEvent(story, 'blur');
    expect(styleOf(story).boxShadow).toBeUndefined();
  });

  it('TG-971 marks the story button as busy only while it sends', async () => {
    let finish: (value: never) => void = () => undefined;
    create.mockReturnValue(new Promise<never>((resolve) => (finish = resolve)));
    await renderCarousel();
    const story = () => screen.getByRole('button', { name: ADD_STORY });
    expect(story().props.accessibilityState).toMatchObject({ busy: false });

    await fireEvent.press(story());

    await waitFor(() => expect(story().props.accessibilityState).toMatchObject({ busy: true }));
    finish({} as never);
    await waitFor(() => expect(story().props.accessibilityState).toMatchObject({ busy: false }));
  });

  it('TG-971 reads the result out: sent and refused', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    await renderCarousel();
    await fireEvent.press(screen.getByRole('button', { name: ADD_STORY }));
    await screen.findByText(SENT);
    expect(announce).toHaveBeenCalledWith(SENT);

    pick.mockResolvedValue({ kind: 'tooLarge' });
    await fireEvent.press(screen.getByRole('button', { name: ADD_STORY }));
    await screen.findByText(TOO_LARGE);
    expect(announce).toHaveBeenCalledWith(TOO_LARGE);
  });

  it('TG-971 writes the refusal as an alert in the danger colour', async () => {
    pick.mockResolvedValue({ kind: 'tooLarge' });
    await renderCarousel();

    await fireEvent.press(screen.getByRole('button', { name: ADD_STORY }));

    const refusal = await screen.findByText(TOO_LARGE);
    expect(refusal.props.accessibilityRole).toBe('alert');
    expect(styleOf(refusal).color).toBe(colors.dia.state.danger);
    expect(styleOf(refusal).fontSize).toBeDefined();
  });

  it('TG-971 does not say «too large» when the picker is cancelled', async () => {
    pick.mockResolvedValue({ kind: 'canceled' });
    await renderCarousel();

    await fireEvent.press(screen.getByRole('button', { name: ADD_STORY }));

    await waitFor(() => expect(pick).toHaveBeenCalled());
    expect(screen.queryByText(TOO_LARGE)).toBeNull();
  });

  it('TG-971 clears the «too large» message when the next try is cancelled', async () => {
    pick.mockResolvedValueOnce({ kind: 'tooLarge' });
    await renderCarousel();
    await fireEvent.press(screen.getByRole('button', { name: ADD_STORY }));
    await screen.findByText(TOO_LARGE);

    pick.mockResolvedValueOnce({ kind: 'canceled' });
    await fireEvent.press(screen.getByRole('button', { name: ADD_STORY }));

    await waitFor(() => expect(screen.queryByText(TOO_LARGE)).toBeNull());
  });

  it('TG-971 clears the server error and the «sent» message on the next try', async () => {
    create.mockRejectedValueOnce(
      new AppError({ kind: 'http', code: 'IMAGE_TOO_LARGE', retryable: false }),
    );
    await renderCarousel();
    await fireEvent.press(screen.getByRole('button', { name: ADD_STORY }));
    await screen.findByText(TOO_LARGE);

    create.mockReturnValue(new Promise<never>(() => undefined));
    await fireEvent.press(screen.getByRole('button', { name: ADD_STORY }));

    await waitFor(() => expect(screen.queryByText(TOO_LARGE)).toBeNull());
  });
});
