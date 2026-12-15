import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { apodImage, apodVideo } from '../../../../__mocks__/apod';
import i18n from '../../../shared/i18n';
import { formatApodDate } from '../../apod/formatApodDate';
import { ApodFeedCard } from './ApodFeedCard';

afterEach(() => {
  jest.restoreAllMocks();
});

describe('ApodFeedCard (TG-860)', () => {
  it('shows the badge, title, formatted date and APOD image with 16:9 ratio', async () => {
    await render(<ApodFeedCard apod={apodImage} onOpen={jest.fn()} />);

    expect(screen.getByText('Imatge del dia')).toBeOnTheScreen();
    expect(screen.getByText(apodImage.title)).toBeOnTheScreen();
    expect(screen.getByText(formatApodDate(apodImage.date, i18n.language))).toBeOnTheScreen();
    const image = screen.getByRole('image', { name: apodImage.title });
    expect(image.props.source).toEqual({ uri: apodImage.url });
    expect(StyleSheet.flatten(image.props.style).aspectRatio).toBe(16 / 9);
    expect(screen.queryByText("Vídeo de l'APOD")).toBeNull();
  });

  it('calls onOpen when pressing the card button', async () => {
    const onOpen = jest.fn();
    await render(<ApodFeedCard apod={apodImage} onOpen={onOpen} />);

    const button = screen.getByRole('button');
    expect(button.props.accessibilityHint).toBe('Obre la imatge astronòmica del dia');

    await fireEvent.press(button);

    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('renders video APODs with the video placeholder instead of an Image', async () => {
    const onOpen = jest.fn();
    await render(<ApodFeedCard apod={apodVideo} onOpen={onOpen} />);

    expect(screen.getByText('Imatge del dia')).toBeOnTheScreen();
    expect(screen.getByText(apodVideo.title)).toBeOnTheScreen();
    expect(screen.getByText(formatApodDate(apodVideo.date, i18n.language))).toBeOnTheScreen();
    expect(screen.getByText("Vídeo de l'APOD")).toBeOnTheScreen();
    expect(screen.queryByRole('image')).toBeNull();

    await fireEvent.press(screen.getByRole('button'));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it.each([['http://apod.nasa.gov/orion.jpg'], ['javascript:alert(1)']])(
    'falls back to the placeholder without rendering an Image for unsafe URL %s',
    async (unsafeUrl) => {
      await render(<ApodFeedCard apod={{ ...apodImage, url: unsafeUrl }} onOpen={jest.fn()} />);

      expect(screen.queryByRole('image')).toBeNull();
      expect(screen.getByText("Vídeo de l'APOD")).toBeOnTheScreen();
    },
  );
});
