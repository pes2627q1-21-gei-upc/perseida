import { fireEvent, render, screen } from '@testing-library/react-native';
import {
  AccessibilityInfo,
  Platform,
  type StyleProp,
  StyleSheet,
  type ViewStyle,
} from 'react-native';

import { launchEvent, lunarEvent, AFTER_THE_EVENTS, setToday } from '../../../../__mocks__/events';
import i18n from '../../../shared/i18n';
import { colors, focusRingShadow, spacing, touch, typography } from '../../../shared/theme';
import type { ClassifiedEvent } from '../classifyEvents';
import { EventRow } from './EventRow';

const launch: ClassifiedEvent = { ...launchEvent, status: 'upcoming' };
const fullMoon: ClassifiedEvent = { ...lunarEvent, status: 'upcoming' };

/** The distance text in Catalan: the whole kilometres, formatted for the language. */
function distanceText(km: string) {
  return i18n.t('events.search.distance', { distance: km });
}

afterEach(async () => {
  jest.restoreAllMocks();
  await i18n.changeLanguage('ca');
});

beforeEach(() => setToday());
afterEach(() => jest.useRealTimers());

describe('EventRow distance (TG-51, criterion 6)', () => {
  it('shows no distance when it has none', async () => {
    await render(<EventRow event={fullMoon} />);

    expect(screen.queryByText(distanceText('0'))).toBeNull();
    expect(screen.getByLabelText(/^Full Moon, Lluna, /)).toBeTruthy();
  });

  it('shows the distance in whole kilometres, formatted in the language of the app', async () => {
    await render(<EventRow event={launch} distanceKm={7390.58} />);

    // The translation does interpolate the number.
    expect(distanceText('7.391')).toContain('7.391');
    expect(screen.getByText(distanceText('7.391'))).toBeTruthy();
  });

  it('formats the distance in the current language', async () => {
    await i18n.changeLanguage('en');

    await render(<EventRow event={launch} distanceKm={7390.58} />);

    expect(screen.getByText(distanceText('7,391'))).toBeTruthy();
  });

  it('rounds to the nearest kilometre', async () => {
    await render(<EventRow event={launch} distanceKm={504.4} />);

    expect(screen.getByText(distanceText('504'))).toBeTruthy();
  });

  it('includes the distance in the name read by screen readers', async () => {
    await render(<EventRow event={launch} distanceKm={7390.58} />);

    const row = screen.getByLabelText(new RegExp(`^${launchEvent.title.replace(/[|]/g, '\\|')}, `));
    expect(row.props.accessibilityLabel).toContain(distanceText('7.391'));
  });

  it('is not a button when it opens nothing (the list of the Events tab)', async () => {
    await render(<EventRow event={launch} distanceKm={7390.58} />);

    expect(screen.queryAllByRole('button')).toEqual([]);
  });
});

/** Name of the star of an event: «Segueix <title>» in Catalan. */
function follow(title: string) {
  return i18n.t('events.subscription.follow', { title });
}

/** Height and width the star takes for touch: its size or its minimum size. */
function touchSize(element: { props: { style?: unknown } }) {
  const style = StyleSheet.flatten(element.props.style as StyleProp<ViewStyle>) ?? {};
  const size = (value: unknown) => (typeof value === 'number' ? value : 0);
  return {
    height: Math.max(size(style.height), size(style.minHeight)),
    width: Math.max(size(style.width), size(style.minWidth)),
  };
}

describe('EventRow subscription star (TG-53, criteria 7 and 8)', () => {
  it('has no star when it cannot subscribe (the map)', async () => {
    await render(<EventRow event={fullMoon} />);

    expect(screen.queryByRole('button', { name: follow(lunarEvent.title) })).toBeNull();
  });

  it('is a button named after the event that announces it is not followed', async () => {
    await render(<EventRow event={fullMoon} subscribed={false} onToggleSubscription={jest.fn()} />);

    expect(follow(lunarEvent.title)).toContain(lunarEvent.title);
    expect(
      screen.getByRole('button', { name: follow(lunarEvent.title), selected: false }),
    ).toBeTruthy();
  });

  it('announces that the event is followed', async () => {
    await render(<EventRow event={fullMoon} subscribed onToggleSubscription={jest.fn()} />);

    expect(
      screen.getByRole('button', { name: follow(lunarEvent.title), selected: true }),
    ).toBeTruthy();
  });

  it('reports the press of the star', async () => {
    const onToggle = jest.fn();
    await render(<EventRow event={fullMoon} subscribed={false} onToggleSubscription={onToggle} />);

    await fireEvent.press(screen.getByRole('button', { name: follow(lunarEvent.title) }));

    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it('gives the star a touch target of at least touch.min', async () => {
    await render(<EventRow event={fullMoon} subscribed={false} onToggleSubscription={jest.fn()} />);

    const size = touchSize(screen.getByRole('button', { name: follow(lunarEvent.title) }));
    expect(size.height).toBeGreaterThanOrEqual(touch.min);
    expect(size.width).toBeGreaterThanOrEqual(touch.min);
  });

  it('shows the error of the subscription as an alert in the row', async () => {
    await render(
      <EventRow
        event={fullMoon}
        subscribed={false}
        onToggleSubscription={jest.fn()}
        subscriptionError="Aquest esdeveniment ja ha acabat."
      />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('Aquest esdeveniment ja ha acabat.');
  });

  it('reads the error of the subscription as a polite live region (Android and the web)', async () => {
    await render(
      <EventRow
        event={fullMoon}
        onToggleSubscription={jest.fn()}
        subscriptionError="Aquest esdeveniment ja ha acabat."
      />,
    );

    expect(screen.getByRole('alert')).toHaveProp('accessibilityLiveRegion', 'polite');
    expect(screen.getByRole('alert')).toHaveProp('aria-live', 'polite');
  });

  it('announces the error of the subscription on iOS, which ignores live regions', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');

    await render(
      <EventRow
        event={fullMoon}
        onToggleSubscription={jest.fn()}
        subscriptionError="Aquest esdeveniment ja ha acabat."
      />,
    );

    expect(announce).toHaveBeenCalledWith('Aquest esdeveniment ja ha acabat.');
  });

  it.each(['android', 'web'] as const)(
    'does not announce the error explicitly on %s: the live region reads it',
    async (os) => {
      jest.replaceProperty(Platform, 'OS', os);
      // The native module is already a mock: clear the calls of the tests before.
      const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockClear();

      await render(
        <EventRow
          event={fullMoon}
          onToggleSubscription={jest.fn()}
          subscriptionError="Aquest esdeveniment ja ha acabat."
        />,
      );

      expect(announce).not.toHaveBeenCalled();
    },
  );

  it('disables the star while it cannot know whether the event is followed', async () => {
    const onToggle = jest.fn();
    await render(
      <EventRow event={fullMoon} onToggleSubscription={onToggle} subscriptionDisabled />,
    );

    const star = screen.getByRole('button', { name: follow(lunarEvent.title), disabled: true });
    await fireEvent.press(star);

    expect(onToggle).not.toHaveBeenCalled();
  });

  it('enables the star by default', async () => {
    await render(<EventRow event={fullMoon} onToggleSubscription={jest.fn()} />);

    expect(
      screen.getByRole('button', { name: follow(lunarEvent.title), disabled: false }),
    ).toBeTruthy();
  });

  it('shows no alert without an error', async () => {
    await render(<EventRow event={fullMoon} subscribed={false} onToggleSubscription={jest.fn()} />);

    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps the details not pressable when the row opens nothing: only the star is a button', async () => {
    await render(<EventRow event={fullMoon} subscribed={false} onToggleSubscription={jest.fn()} />);

    expect(screen.getByLabelText(/^Full Moon, Lluna, /)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Full Moon, / })).toBeNull();
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });
});

describe('EventRow opens the summary beside the star (TG-671)', () => {
  function renderBoth(onPress = jest.fn(), onToggle = jest.fn()) {
    return render(
      <EventRow
        event={fullMoon}
        subscribed={false}
        onPress={onPress}
        onToggleSubscription={onToggle}
      />,
    );
  }

  it('makes the details a button, named with all of the event, that says it opens the summary', async () => {
    await renderBoth();

    const details = screen.getByRole('button', { name: /^Full Moon, Lluna, / });
    expect(details.props.accessibilityHint).toBe(i18n.t('events.sheet.openHint'));
    expect(screen.getByRole('button', { name: follow(lunarEvent.title) })).toBeTruthy();
  });

  it('opens the summary when the details are pressed, without following the event', async () => {
    const onPress = jest.fn();
    const onToggle = jest.fn();
    await renderBoth(onPress, onToggle);

    await fireEvent.press(screen.getByRole('button', { name: /^Full Moon, / }));

    expect(onPress).toHaveBeenCalledTimes(1);
    expect(onToggle).not.toHaveBeenCalled();
  });

  it('follows the event when the star is pressed, without opening the summary', async () => {
    const onPress = jest.fn();
    const onToggle = jest.fn();
    await renderBoth(onPress, onToggle);

    await fireEvent.press(screen.getByRole('button', { name: follow(lunarEvent.title) }));

    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('gives the details a touch target of at least touch.min high', async () => {
    await renderBoth();

    const size = touchSize(screen.getByRole('button', { name: /^Full Moon, / }));
    expect(size.height).toBeGreaterThanOrEqual(touch.min);
  });

  it('shows the focus ring on the details with the keyboard, and loses it on leaving', async () => {
    await renderBoth();
    const details = screen.getByRole('button', { name: /^Full Moon, / });
    const ring = focusRingShadow(colors.dia.focusRing);

    expect(details).not.toHaveStyle({ boxShadow: ring });
    await fireEvent(details, 'focus');
    expect(screen.getByRole('button', { name: /^Full Moon, / })).toHaveStyle({ boxShadow: ring });
    await fireEvent(details, 'blur');
    expect(screen.getByRole('button', { name: /^Full Moon, / })).not.toHaveStyle({
      boxShadow: ring,
    });
  });
});

/** The flattened style of a host element. */
function styleOf(element: { props: { style?: unknown } }): ViewStyle {
  return StyleSheet.flatten(element.props.style as StyleProp<ViewStyle>) ?? {};
}

// Layout of the row (review of the mutants of the PR #211): the details take the width beside
// the star, and only there, so a row of the map list is not stretched.
describe('EventRow layout (TG-671)', () => {
  it('puts the details and the star side by side, the details taking the rest of the width', async () => {
    await render(
      <EventRow event={fullMoon} onPress={jest.fn()} onToggleSubscription={jest.fn()} />,
    );

    const details = screen.getByRole('button', { name: /^Full Moon, / });
    expect(styleOf(details).flex).toBe(1);
    const row = details.parent!;
    expect(styleOf(row)).toMatchObject({ flexDirection: 'row', gap: spacing.sm });
    expect(styleOf(row.parent!)).toMatchObject({ gap: spacing.xs });
  });

  it('lets the details that open nothing take the width beside the star too', async () => {
    await render(<EventRow event={fullMoon} onToggleSubscription={jest.fn()} />);

    expect(styleOf(screen.getByLabelText(/^Full Moon, Lluna, /))).toMatchObject({
      flex: 1,
      gap: spacing.md,
      flexDirection: 'row',
    });
  });

  it('does not stretch a row without a star (the map list)', async () => {
    await render(<EventRow event={fullMoon} onPress={jest.fn()} />);

    expect(styleOf(screen.getByRole('button', { name: /^Full Moon, / })).flex).toBeUndefined();
  });

  it('does not stretch the details without a star that open nothing', async () => {
    await render(<EventRow event={fullMoon} />);

    expect(styleOf(screen.getByLabelText(/^Full Moon, Lluna, /)).flex).toBeUndefined();
  });

  it('centres the star on a transparent background until it is pressed', async () => {
    await render(<EventRow event={fullMoon} onToggleSubscription={jest.fn()} />);

    expect(styleOf(screen.getByRole('button', { name: follow(lunarEvent.title) }))).toMatchObject({
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'transparent',
    });
  });

  it('draws the star outlined when not followed and filled when followed', async () => {
    const view = await render(
      <EventRow event={fullMoon} subscribed={false} onToggleSubscription={jest.fn()} />,
    );
    expect(screen.getByTestId('phosphor-react-native-star-regular')).toBeTruthy();

    await view.rerender(<EventRow event={fullMoon} subscribed onToggleSubscription={jest.fn()} />);
    expect(screen.getByTestId('phosphor-react-native-star-fill')).toBeTruthy();
  });

  it('writes the error of the subscription in the danger colour, as a caption', async () => {
    await render(
      <EventRow event={fullMoon} onToggleSubscription={jest.fn()} subscriptionError="Error" />,
    );

    expect(styleOf(screen.getByRole('alert'))).toMatchObject({
      color: colors.dia.state.danger,
      fontSize: typography.caption.fontSize,
    });
  });
});

describe('EventRow: an ended event (TG-972)', () => {
  beforeEach(() => setToday(AFTER_THE_EVENTS));

  it('says it has ended, without the ring of light', async () => {
    await render(<EventRow event={{ ...launch, status: 'active' }} />);

    expect(screen.getByText(i18n.t('events.status.ended'))).toBeTruthy();
    expect(screen.queryByText(i18n.t('events.status.active'))).toBeNull();
    expect(screen.queryByTestId('event-orb-ring', { includeHiddenElements: true })).toBeNull();
  });

  it('cannot be followed', async () => {
    await render(<EventRow event={launch} onToggleSubscription={jest.fn()} />);

    expect(screen.getByRole('button', { name: follow(launch.title), disabled: true })).toBeTruthy();
  });

  it('can still be unfollowed', async () => {
    await render(<EventRow event={launch} subscribed onToggleSubscription={jest.fn()} />);

    expect(
      screen.getByRole('button', { name: follow(launch.title), disabled: false }),
    ).toBeTruthy();
  });
});
