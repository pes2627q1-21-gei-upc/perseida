import { fireEvent, render, screen } from '@testing-library/react-native';

import { apodImage, apodVideo } from '../../../../__mocks__/apod';
import i18n from '../../../shared/i18n';
import { formatApodDate } from '../../apod/formatApodDate';
import { ApodFeedCard } from './ApodFeedCard';

afterEach(() => {
  jest.restoreAllMocks();
});

describe('ApodFeedCard (TG-860)', () => {
  it('shows the badge, title, formatted date and APOD image', async () => {
    await render(<ApodFeedCard apod={apodImage} onOpen={jest.fn()} />);

    expect(screen.getByText('Imatge del dia')).toBeOnTheScreen();
    expect(screen.getByText(apodImage.title)).toBeOnTheScreen();
    expect(screen.getByText(formatApodDate(apodImage.date, i18n.language))).toBeOnTheScreen();
    const image = screen.getByRole('image', { name: apodImage.title });
    expect(image.props.source).toEqual({ uri: apodImage.url });
  });

  it('calls onOpen when pressing the card button', async () => {
    const onOpen = jest.fn();
    await render(<ApodFeedCard apod={apodImage} onOpen={onOpen} />);

    const button = screen.getByRole('button');
    expect(button.props.accessibilityHint).toBe('Obre la imatge astronòmica del dia');

    await fireEvent.press(button);

    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('renders video APODs with title, date and open action', async () => {
    const onOpen = jest.fn();
    await render(<ApodFeedCard apod={apodVideo} onOpen={onOpen} />);

    expect(screen.getByText('Imatge del dia')).toBeOnTheScreen();
    expect(screen.getByText(apodVideo.title)).toBeOnTheScreen();
    expect(screen.getByText(formatApodDate(apodVideo.date, i18n.language))).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button'));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});
