import { render, screen } from '@testing-library/react-native';
import { Linking } from 'react-native';

import { apodImage, apodVideo } from '../../../../__mocks__/apod';
import { ApodMedia } from './ApodMedia';
import { keepInPlayer } from './ApodVideo';

// The native WebView does not run under Jest: a plain View keeps its props for the assertions.
jest.mock('react-native-webview', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { WebView: View };
});

const UNSAFE_URLS = [
  'javascript:alert(document.cookie)',
  'data:text/html;base64,PHNjcmlwdD4=',
  'http://apod.nasa.gov/apod/image/orion.jpg',
  'file:///etc/passwd',
  'https://user:pass@apod.nasa.gov/a.jpg',
];

afterEach(() => {
  jest.restoreAllMocks();
});

describe('ApodMedia: URLs that come from the API', () => {
  it('uses the bundled synthetic image only for the explicit E2E build and exact fixture URL', async () => {
    const previous = process.env.EXPO_PUBLIC_E2E_BUILD;
    process.env.EXPO_PUBLIC_E2E_BUILD = 'true';
    try {
      await render(<ApodMedia apod={{ ...apodImage, url: 'https://127.0.0.1/e2e-apod.jpg' }} />);
      expect(screen.getByTestId('apod-image').props.source).not.toEqual({
        uri: 'https://127.0.0.1/e2e-apod.jpg',
      });
    } finally {
      process.env.EXPO_PUBLIC_E2E_BUILD = previous;
    }
  });

  it('does not replace the synthetic URL in normal builds', async () => {
    const previous = process.env.EXPO_PUBLIC_E2E_BUILD;
    process.env.EXPO_PUBLIC_E2E_BUILD = 'false';
    try {
      await render(<ApodMedia apod={{ ...apodImage, url: 'https://127.0.0.1/e2e-apod.jpg' }} />);
      expect(screen.getByTestId('apod-image').props.source).toEqual({
        uri: 'https://127.0.0.1/e2e-apod.jpg',
      });
    } finally {
      process.env.EXPO_PUBLIC_E2E_BUILD = previous;
    }
  });

  it('does not replace other images in E2E builds', async () => {
    const previous = process.env.EXPO_PUBLIC_E2E_BUILD;
    process.env.EXPO_PUBLIC_E2E_BUILD = 'true';
    try {
      await render(<ApodMedia apod={apodImage} />);
      expect(screen.getByTestId('apod-image').props.source).toEqual({ uri: apodImage.url });
    } finally {
      process.env.EXPO_PUBLIC_E2E_BUILD = previous;
    }
  });

  it.each(UNSAFE_URLS)('does not load the image %s: it shows the error text', async (url) => {
    await render(<ApodMedia apod={{ ...apodImage, url }} />);

    expect(screen.queryByTestId('apod-image')).not.toBeOnTheScreen();
    expect(screen.getByText("No s'ha pogut carregar la imatge o el vídeo.")).toBeOnTheScreen();
  });

  it.each(UNSAFE_URLS)('does not open the player for the video %s', async (url) => {
    await render(<ApodMedia apod={{ ...apodVideo, url }} />);

    expect(screen.queryByTestId('apod-video')).not.toBeOnTheScreen();
    expect(screen.getByText("No s'ha pogut carregar la imatge o el vídeo.")).toBeOnTheScreen();
  });

  it('loads a plain https image', async () => {
    await render(<ApodMedia apod={apodImage} />);

    expect(screen.getByTestId('apod-image').props.source).toEqual({ uri: apodImage.url });
  });

  it('opens the player with the hardened WebView settings', async () => {
    await render(<ApodMedia apod={apodVideo} />);

    const player = screen.getByTestId('apod-video');
    expect(player.props.originWhitelist).toEqual(['https://*']);
    expect(player.props.mixedContentMode).toBe('never');
    expect(player.props.allowFileAccess).toBe(false);
    expect(player.props.allowUniversalAccessFromFileURLs).toBe(false);
    expect(player.props.thirdPartyCookiesEnabled).toBe(false);
    expect(player.props.setSupportMultipleWindows).toBe(false);
  });
});

describe('keepInPlayer: links that leave the player', () => {
  const video = 'https://www.youtube.com/embed/abc123';
  const request = (url: string) =>
    ({ url, isTopFrame: true }) as Parameters<typeof keepInPlayer>[0];

  it('hands only https links to the system browser', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);

    keepInPlayer(request('http://evil.example/page'), video);
    keepInPlayer(request('javascript:alert(1)'), video);
    keepInPlayer(request('https://user:pass@evil.example/page'), video);

    expect(openURL).not.toHaveBeenCalled();
  });

  it('still opens a plain https link outside the player', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);

    expect(keepInPlayer(request('https://evil.example/page'), video)).toBe(false);

    expect(openURL).toHaveBeenCalledWith('https://evil.example/page');
  });
});
