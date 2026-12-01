import { fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, Platform } from 'react-native';

import { LocationMessage } from './LocationMessage';

describe('LocationMessage', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('shows the message as a polite live region (TG-72, WCAG 4.1.3)', async () => {
    await render(<LocationMessage message="Sense ubicació" retryLabel="Torna-ho a provar" />);

    expect(screen.getByText('Sense ubicació').props.accessibilityLiveRegion).toBe('polite');
  });

  describe('announcement by hand', () => {
    it('on iOS announces the message, and again when it changes', async () => {
      jest.replaceProperty(Platform, 'OS', 'ios');
      const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockClear();
      const { rerender } = await render(
        <LocationMessage message="Primer" retryLabel="Reintenta" />,
      );
      expect(announce).toHaveBeenCalledTimes(1);
      expect(announce).toHaveBeenLastCalledWith('Primer');

      await rerender(<LocationMessage message="Segon" retryLabel="Reintenta" />);

      expect(announce).toHaveBeenCalledTimes(2);
      expect(announce).toHaveBeenLastCalledWith('Segon');
    });

    it('on iOS does not announce again when only the retry changes, not the message', async () => {
      jest.replaceProperty(Platform, 'OS', 'ios');
      const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockClear();
      const { rerender } = await render(<LocationMessage message="Igual" retryLabel="Reintenta" />);

      await rerender(
        <LocationMessage message="Igual" retryLabel="Reintenta" onRetry={jest.fn()} />,
      );

      expect(announce).toHaveBeenCalledTimes(1);
    });

    it('on Android announces nothing by hand', async () => {
      jest.replaceProperty(Platform, 'OS', 'android');
      const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockClear();

      await render(<LocationMessage message="Sense ubicació" retryLabel="Reintenta" />);

      expect(announce).not.toHaveBeenCalled();
    });
  });

  describe('retry button', () => {
    it('is there with onRetry and calls it when pressed', async () => {
      const onRetry = jest.fn();
      await render(
        <LocationMessage message="Error" retryLabel="Torna-ho a provar" onRetry={onRetry} />,
      );

      await fireEvent.press(screen.getByRole('button', { name: 'Torna-ho a provar' }));

      expect(onRetry).toHaveBeenCalledTimes(1);
    });

    it('is not there without onRetry', async () => {
      await render(<LocationMessage message="Denegat" retryLabel="Torna-ho a provar" />);

      expect(screen.queryByRole('button')).toBeNull();
      expect(screen.queryByText('Torna-ho a provar')).toBeNull();
    });
  });
});
