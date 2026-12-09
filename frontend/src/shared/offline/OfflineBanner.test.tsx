/**
 * TG-66 #789 (criteri 1): the notice that the app is offline. It is a polite live region, so a
 * screen reader says it without interrupting (WCAG 2.2 AA, 4.1.3 Status Messages).
 */
import { act, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, Platform } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import ca from '../../../locales/ca.json';
import en from '../../../locales/en.json';
import es from '../../../locales/es.json';
import i18n from '../i18n';
import * as db from './db';
import { OfflineBanner } from './OfflineBanner';

type NetworkState = { isConnected?: boolean; isInternetReachable?: boolean };
const network = jest.requireMock('expo-network') as {
  setNetworkState: (state: NetworkState) => void;
};

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

const OFFLINE = { isConnected: false, isInternetReachable: false };
const ONLINE = { isConnected: true, isInternetReachable: true };

async function renderBanner() {
  return render(
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <OfflineBanner />
    </SafeAreaProvider>,
  );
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

const message = () => i18n.t('offline.banner');

beforeEach(() => {
  network.setNetworkState({});
});

describe('OfflineBanner (TG-66 #789, criteri 1)', () => {
  it('has its text in Catalan, Spanish and English', () => {
    for (const locale of [ca, es, en] as Record<string, unknown>[]) {
      const offline = locale.offline as Record<string, unknown> | undefined;
      expect(typeof offline?.banner).toBe('string');
      expect((offline?.banner as string).length).toBeGreaterThan(0);
    }
  });

  it('shows nothing while online', async () => {
    network.setNetworkState(ONLINE);

    await renderBanner();

    expect(screen.queryByText(message())).toBeNull();
  });

  it('shows nothing while the connection is still unknown', async () => {
    await renderBanner();

    expect(screen.queryByText(message())).toBeNull();
  });

  it('is visible while offline', async () => {
    network.setNetworkState(OFFLINE);

    await renderBanner();

    expect(screen.getByText(message())).toBeOnTheScreen();
  });

  it('is a polite live region (Android) with the status role (web)', async () => {
    network.setNetworkState(OFFLINE);

    await renderBanner();

    const props = ancestorsProps(screen.getByText(message()) as unknown as Node);
    expect(props.some((p) => p.accessibilityLiveRegion === 'polite')).toBe(true);
    expect(props.some((p) => p.role === 'status' || p.accessibilityRole === 'status')).toBe(true);
  });

  it('appears when the connection drops and hides when it comes back', async () => {
    network.setNetworkState(ONLINE);
    const { unmount } = await renderBanner();

    await act(async () => network.setNetworkState(OFFLINE));
    expect(screen.getByText(message())).toBeOnTheScreen();

    await act(async () => network.setNetworkState(ONLINE));
    expect(screen.queryByText(message())).toBeNull();

    await unmount();
  });
});

describe('OfflineBanner on iOS (TG-66 #789, criteri 1)', () => {
  // VoiceOver has no live regions: the message is announced when the banner appears. jest-expo
  // already mocks announceForAccessibility, so each test clears the calls of the previous ones.
  const originalOS = Platform.OS;

  afterEach(() => {
    Platform.OS = originalOS;
    jest.restoreAllMocks();
  });

  it('announces the message when the connection drops, and not while online', async () => {
    Platform.OS = 'ios';
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    announce.mockClear();
    network.setNetworkState(ONLINE);
    const { unmount } = await renderBanner();
    expect(announce).not.toHaveBeenCalled();

    await act(async () => network.setNetworkState(OFFLINE));

    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith(message());
    await unmount();
  });

  it('does not announce it on Android, where the live region already says it', async () => {
    Platform.OS = 'android';
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    announce.mockClear();
    network.setNetworkState(OFFLINE);

    const { unmount } = await renderBanner();

    expect(screen.getByText(message())).toBeOnTheScreen();
    expect(announce).not.toHaveBeenCalled();
    await unmount();
  });
});

describe('OfflineBanner without persistent storage (TG-66 #794, PR 5b)', () => {
  // The web without cross-origin isolation keeps the outbox in memory: the notice must not
  // promise that what is done will be kept.
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('shows the text of the volatile storage', async () => {
    jest.spyOn(db, 'isOfflineStoragePersistent').mockReturnValue(false);
    network.setNetworkState(OFFLINE);

    const { unmount } = await renderBanner();

    expect(screen.getByText(i18n.t('offline.bannerVolatile'))).toBeOnTheScreen();
    expect(screen.queryByText(message())).toBeNull();
    await unmount();
  });

  it('keeps the usual text with persistent storage', async () => {
    jest.spyOn(db, 'isOfflineStoragePersistent').mockReturnValue(true);
    network.setNetworkState(OFFLINE);

    const { unmount } = await renderBanner();

    expect(screen.getByText(message())).toBeOnTheScreen();
    expect(screen.queryByText(i18n.t('offline.bannerVolatile'))).toBeNull();
    await unmount();
  });
});
