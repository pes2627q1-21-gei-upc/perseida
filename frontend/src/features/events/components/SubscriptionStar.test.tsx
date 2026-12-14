import { fireEvent, render, screen, userEvent } from '@testing-library/react-native';
import * as ReactNative from 'react-native';
import { StyleSheet } from 'react-native';

import i18n from '../../../shared/i18n';
import { colors, touch } from '../../../shared/theme';
import { SubscriptionStar } from './SubscriptionStar';

// Review of the PR #218: react-native-web does not read `accessibilityState`, so on the web the
// star was a <button> that never said whether the event is followed (WCAG 4.1.2). It is a
// toggle button: `aria-pressed` on the web, `accessibilityState` on Android and iOS.

const NAME = i18n.t('events.subscription.follow', { title: 'Full Moon' });
const PRESSED_HOLD_MS = 400;
const PRESSED_CHECKPOINT_MS = 150;

function directSurfaceOf(button: ReturnType<typeof screen.getByRole>) {
  const surface = screen
    .root!.queryAll(
      (node) => node.parent === button && (node.type === 'View' || node.type === 'RCTView'),
    )
    .at(0);
  if (!surface) throw new Error('SubscriptionStar must paint its inner View surface.');
  return surface;
}

function pausedLongPressUser(onHoldStarted: () => void) {
  return userEvent.setup({
    advanceTimers: (ms) => {
      jest.advanceTimersByTime(ms === PRESSED_HOLD_MS ? PRESSED_CHECKPOINT_MS : ms);
      if (ms === PRESSED_HOLD_MS) onHoldStarted();
    },
  });
}

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('SubscriptionStar: the state of the toggle (review of the PR #218)', () => {
  it.each([true, false])('says pressed=%s on the web too', async (subscribed) => {
    await render(
      <SubscriptionStar
        title="Full Moon"
        subscribed={subscribed}
        disabled={false}
        onPress={jest.fn()}
      />,
    );

    const star = screen.getByRole('button', { name: NAME });
    expect(star.props['aria-pressed']).toBe(subscribed);
    // Android and iOS keep reading it from accessibilityState.
    expect(star.props.accessibilityState).toEqual(
      expect.objectContaining({ selected: subscribed }),
    );
  });
});

describe('SubscriptionStar: native button surface (TG-866)', () => {
  it('keeps static touch geometry on Pressable and paints its surface inside', async () => {
    jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('dark');
    await render(
      <SubscriptionStar
        title="Full Moon"
        subscribed={false}
        disabled={false}
        onPress={jest.fn()}
      />,
    );

    const star = screen.getByRole('button', { name: NAME });
    const surface = directSurfaceOf(star);

    expect(typeof star.props.style).not.toBe('function');
    expect(StyleSheet.flatten(star.props.style)).toMatchObject({
      minWidth: touch.min,
      minHeight: touch.min,
      backgroundColor: 'transparent',
    });
    expect(StyleSheet.flatten(surface.props.style)).toMatchObject({
      minWidth: touch.min,
      minHeight: touch.min,
      borderRadius: expect.any(Number),
      backgroundColor: 'transparent',
      opacity: 1,
    });
  });

  it('shows pressed feedback on the inner surface', async () => {
    jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('dark');
    await render(
      <SubscriptionStar
        title="Full Moon"
        subscribed={false}
        disabled={false}
        onPress={jest.fn()}
      />,
    );
    const star = screen.getByRole('button', { name: NAME });
    const surface = directSurfaceOf(star);
    const background = () => StyleSheet.flatten(surface.props.style).backgroundColor;

    expect(background()).toBe('transparent');
    jest.useFakeTimers();
    let holdStarted!: () => void;
    const started = new Promise<void>((resolve) => (holdStarted = resolve));
    const holding = pausedLongPressUser(holdStarted).longPress(star, {
      duration: PRESSED_HOLD_MS,
    });
    await started;
    expect(background()).toBe(colors.nit.surface.onGlass);
    jest.advanceTimersByTime(PRESSED_HOLD_MS - PRESSED_CHECKPOINT_MS);
    await holding;
    expect(background()).toBe('transparent');
  });

  it('dims the inner surface when disabled and does not press', async () => {
    const onPress = jest.fn();
    await render(
      <SubscriptionStar title="Full Moon" subscribed={false} disabled onPress={onPress} />,
    );
    const star = screen.getByRole('button', { name: NAME, disabled: true });
    const surface = directSurfaceOf(star);
    expect(StyleSheet.flatten(surface.props.style).opacity).toBe(0.5);
    await fireEvent.press(star);
    expect(onPress).not.toHaveBeenCalled();
  });
});
