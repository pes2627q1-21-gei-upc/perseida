import { fireEvent, render, screen } from '@testing-library/react-native';

import { makeStory } from '../../../../__mocks__/stories';
import { StoryPhotoBubble } from './StoryPhotoBubble';

describe('StoryPhotoBubble', () => {
  it('shows the author, review and unseen states accessibly and opens the story', async () => {
    const story = makeStory(1, { status: 'in_review' });
    const onOpen = jest.fn();
    const markSeen = jest.fn();

    await render(
      <StoryPhotoBubble
        story={story}
        seen={new Set()}
        markSeen={markSeen}
        onOpen={onOpen}
      />,
    );

    const bubble = screen.getByRole('button', {
      name: 'Foto de Laia de l’esdeveniment, en revisió, sense veure',
    });
    expect(screen.getByText('En revisió')).toBeOnTheScreen();
    expect(screen.getByTestId(`story-image-${story.id}`).props.source).toEqual({
      uri: 'http://api.test/media/stories/photo-1.jpg',
    });

    await fireEvent.press(bubble);

    expect(markSeen).toHaveBeenCalledWith(story.id);
    expect(onOpen).toHaveBeenCalledWith(story);
  });

  it('does not add the unseen label when the story has already been seen', async () => {
    const story = makeStory(2);

    await render(
      <StoryPhotoBubble
        story={story}
        seen={new Set([story.id])}
        markSeen={jest.fn()}
        onOpen={jest.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: 'Foto de Laia de l’esdeveniment' })).toBeOnTheScreen();
    expect(screen.getByText('Laia')).toBeOnTheScreen();
  });
});
