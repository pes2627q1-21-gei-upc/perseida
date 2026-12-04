/**
 * TG-66: the toast of the app, at the bottom over the tab bar. It says that a write was kept to
 * send later. It is a polite live region (WCAG 2.2 AA, 4.1.3 Status Messages), it is announced on
 * iOS, it goes away by itself after 4 s or when touched, and with reduced motion it does not move.
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, Platform } from 'react-native';
import * as Reanimated from 'react-native-reanimated';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { showToast, ToastHost } from './Toast';

jest.mock('phosphor-react-native', () => {
  const { createElement } = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  return {
    ...jest.requireActual('phosphor-react-native'),
    CloudCheck: () => createElement(View, { testID: 'icon-CloudCheck' }),
  };
});

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

const TEXT = "Desat. S'enviarà quan tornis a tenir connexió.";
const DURATION_MS = 4000;
const originalOS = Platform.OS;

async function renderHost() {
  return render(
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <ToastHost />
    </SafeAreaProvider>,
  );
}

async function show(text = TEXT) {
  await act(async () => {
    showToast(text);
  });
}

async function advance(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

type Node = { props: Record<string, unknown>; parent: unknown };

/** The props of the element or of any of its ancestors. */
function ancestorsProps(node: Node): Record<string, unknown>[] {
  const props: Record<string, unknown>[] = [];
  let current: Node | null = node;
  while (current) {
    props.push(current.props ?? {});
    current = current.parent as Node | null;
  }
  return props;
}

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(async () => {
  await act(async () => {
    jest.runOnlyPendingTimers();
  });
  jest.useRealTimers();
  Platform.OS = originalOS;
  jest.restoreAllMocks();
});

describe('Toast (TG-66)', () => {
  it('shows nothing until a toast is asked for', async () => {
    await renderHost();

    expect(screen.queryByText(TEXT)).toBeNull();
  });

  it('shows the text of showToast, with the CloudCheck icon hidden from the screen reader', async () => {
    await renderHost();

    await show();

    expect(screen.getByText(TEXT)).toBeOnTheScreen();
    const icon = screen.getByTestId('icon-CloudCheck', { includeHiddenElements: true });
    const hidden = ancestorsProps(icon as unknown as Node);
    expect(hidden.some((p) => p.accessibilityElementsHidden === true)).toBe(true);
    expect(hidden.some((p) => p.importantForAccessibility === 'no-hide-descendants')).toBe(true);
  });

  it('is a polite live region (Android) with the status role (web)', async () => {
    await renderHost();

    await show();

    const props = ancestorsProps(screen.getByText(TEXT) as unknown as Node);
    expect(props.some((p) => p.accessibilityLiveRegion === 'polite')).toBe(true);
    expect(props.some((p) => p.role === 'status' || p.accessibilityRole === 'status')).toBe(true);
  });

  it('goes away by itself after 4 s, not before', async () => {
    await renderHost();
    await show();

    await advance(DURATION_MS - 1);
    expect(screen.getByText(TEXT)).toBeOnTheScreen();

    // 4 s and the time of the fade.
    await advance(1000);
    expect(screen.queryByText(TEXT)).toBeNull();
  });

  it('goes away when touched', async () => {
    await renderHost();
    await show();

    await fireEvent.press(screen.getByText(TEXT));
    await advance(1000);

    expect(screen.queryByText(TEXT)).toBeNull();
  });

  it('with reduced motion appears and leaves at once, with no animation', async () => {
    jest.spyOn(Reanimated, 'useReducedMotion').mockReturnValue(true);
    const timing = jest.spyOn(Reanimated, 'withTiming');
    await renderHost();
    await show();
    expect(screen.getByText(TEXT)).toBeOnTheScreen();

    await fireEvent.press(screen.getByText(TEXT));

    expect(screen.queryByText(TEXT)).toBeNull();
    expect(timing).not.toHaveBeenCalled();
  });

  it('with reduced motion is gone exactly at 4 s', async () => {
    jest.spyOn(Reanimated, 'useReducedMotion').mockReturnValue(true);
    await renderHost();
    await show();

    await advance(DURATION_MS - 1);
    expect(screen.getByText(TEXT)).toBeOnTheScreen();

    await advance(1);
    expect(screen.queryByText(TEXT)).toBeNull();
  });
});

describe('Toast on iOS and Android (TG-66)', () => {
  // VoiceOver has no live regions. jest-expo already mocks announceForAccessibility, so each test
  // clears the calls of the previous ones.
  it('announces the text on iOS', async () => {
    Platform.OS = 'ios';
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    announce.mockClear();
    await renderHost();

    await show();

    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith(TEXT);
  });

  it('does not announce it on Android, where the live region already says it', async () => {
    Platform.OS = 'android';
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    announce.mockClear();
    await renderHost();

    await show();

    expect(screen.getByText(TEXT)).toBeOnTheScreen();
    expect(announce).not.toHaveBeenCalled();
  });
});
