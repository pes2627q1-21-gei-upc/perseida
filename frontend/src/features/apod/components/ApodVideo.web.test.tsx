import { fireEvent, render, screen } from '@testing-library/react-native';
import { Linking } from 'react-native';

import { apodVideo } from '../../../../__mocks__/apod';
import { ApodVideo } from './ApodVideo.web';

const VIDEO_LABEL = "Vídeo de l'APOD";
const OPEN_VIDEO = 'Obre el vídeo en una pestanya nova';

const browser = globalThis as { crossOriginIsolated?: boolean; HTMLIFrameElement?: unknown };

/** Jest has no DOM: stands in for the browser's iframe class, with or without `credentialless`. */
function stubIframes({ isolated, credentialless }: { isolated: boolean; credentialless: boolean }) {
  browser.crossOriginIsolated = isolated;
  class Frame {}
  if (credentialless) Object.defineProperty(Frame.prototype, 'credentialless', { value: '' });
  browser.HTMLIFrameElement = Frame;
}

afterEach(() => {
  delete browser.crossOriginIsolated;
  delete browser.HTMLIFrameElement;
  jest.restoreAllMocks();
});

describe('ApodVideo (web)', () => {
  it('frames the video in a sandboxed iframe that is labelled for screen readers', async () => {
    const onError = jest.fn();
    await render(<ApodVideo url={apodVideo.url} label={VIDEO_LABEL} onError={onError} />);

    const frame = screen.root!;
    expect(frame.props.src).toBe(apodVideo.url);
    expect(frame.props.title).toBe(VIDEO_LABEL);
    expect(frame.props.sandbox).toBe('allow-scripts allow-same-origin allow-presentation');
    expect(frame.props.sandbox).not.toContain('allow-top-navigation');
    expect(frame.props.referrerPolicy).toBe('strict-origin-when-cross-origin');
  });

  it('loads the frame credentialless so the cross-origin isolated page (COEP, TG-66) can embed it', async () => {
    await render(<ApodVideo url={apodVideo.url} label={VIDEO_LABEL} onError={jest.fn()} />);

    // React DOM treats `credentialless` as a boolean attribute: an empty string would drop it (TG-832).
    expect(screen.root!.props.credentialless).toBe(true);
  });

  it('reports a failed load so the screen can show its error text', async () => {
    const onError = jest.fn();
    await render(<ApodVideo url={apodVideo.url} label={VIDEO_LABEL} onError={onError} />);

    screen.root!.props.onError();

    expect(onError).toHaveBeenCalledTimes(1);
  });

  it.each([
    'https://evil.example/embed/abc',
    'https://www.youtube.com.evil.example/embed/abc',
    'https://www.youtube.com:8443/embed/abc',
    'https://localhost:8081/apod',
  ])('does not frame %s: it reports the error instead', async (url) => {
    const onError = jest.fn();
    await render(<ApodVideo url={url} label={VIDEO_LABEL} onError={onError} />);

    expect(screen.root).toBeUndefined();
    expect(onError).toHaveBeenCalled();
  });

  it('does not frame apod.nasa.gov: it redirects to a page that refuses to be framed (TG-832)', async () => {
    const onError = jest.fn();
    await render(
      <ApodVideo
        url="https://apod.nasa.gov/apod/image/2412/video.mp4"
        label={VIDEO_LABEL}
        onError={onError}
      />,
    );

    expect(screen.root).toBeUndefined();
    expect(onError).toHaveBeenCalled();
  });

  describe('isolated page in a browser without credentialless frames (Firefox, TG-832)', () => {
    it('offers a link to the video instead of a frame that would stay blocked', async () => {
      stubIframes({ isolated: true, credentialless: false });
      const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
      await render(<ApodVideo url={apodVideo.url} label={VIDEO_LABEL} onError={jest.fn()} />);

      expect(screen.root!.props.src).toBeUndefined();
      fireEvent.press(screen.getByText(OPEN_VIDEO));

      // The embed URL only works inside a frame (YouTube answers error 153 as a page): the link
      // goes to the watch page of the same video (TG-832).
      expect(openURL).toHaveBeenCalledWith('https://www.youtube.com/watch?v=abc123');
    });

    it('links to the watch page without the embed parameters', async () => {
      stubIframes({ isolated: true, credentialless: false });
      const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
      await render(
        <ApodVideo
          url="https://www.youtube.com/embed/aqz-KE-bpKQ?rel=0&autoplay=1"
          label={VIDEO_LABEL}
          onError={jest.fn()}
        />,
      );

      fireEvent.press(screen.getByText(OPEN_VIDEO));

      expect(openURL).toHaveBeenCalledWith('https://www.youtube.com/watch?v=aqz-KE-bpKQ');
    });

    it('opens a YouTube URL that is not an embed as it is', async () => {
      stubIframes({ isolated: true, credentialless: false });
      const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
      const url = 'https://www.youtube.com/watch?v=abc123';
      await render(<ApodVideo url={url} label={VIDEO_LABEL} onError={jest.fn()} />);

      fireEvent.press(screen.getByText(OPEN_VIDEO));

      expect(openURL).toHaveBeenCalledWith(url);
    });

    it('names the video in the accessible name of the link, starting with the visible text', async () => {
      stubIframes({ isolated: true, credentialless: false });
      await render(<ApodVideo url={apodVideo.url} label={VIDEO_LABEL} onError={jest.fn()} />);

      expect(screen.getByLabelText(`${OPEN_VIDEO}: ${VIDEO_LABEL}`)).toBeTruthy();
    });

    it('keeps the screen alive when the link cannot be opened', async () => {
      stubIframes({ isolated: true, credentialless: false });
      jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('blocked'));
      await render(<ApodVideo url={apodVideo.url} label={VIDEO_LABEL} onError={jest.fn()} />);

      expect(() => fireEvent.press(screen.getByText(OPEN_VIDEO))).not.toThrow();
    });

    it.each([
      ['Chromium: the frame is credentialless', { isolated: true, credentialless: true }],
      ['Safari: the page is not isolated', { isolated: false, credentialless: false }],
    ])('still frames the video in %s', async (_name, support) => {
      stubIframes(support);
      await render(<ApodVideo url={apodVideo.url} label={VIDEO_LABEL} onError={jest.fn()} />);

      expect(screen.root!.props.src).toBe(apodVideo.url);
      expect(screen.queryByText(OPEN_VIDEO)).toBeNull();
    });
  });
});
