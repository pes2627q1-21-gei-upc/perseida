import { fireEvent, render, screen } from '@testing-library/react-native';
import { BottomTabBarHeightContext } from 'expo-router/tabs';
import type { ComponentProps } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { cityPark, darkValley, hillTop, zones } from '../../../../__mocks__/zones';
import { AppError, errorMessage, NETWORK_ERROR_CODE } from '../../../shared/errors';
import i18n from '../../../shared/i18n';
import { buildTheme } from '../../../shared/theme';
import { ZoneList } from './ZoneList';

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

const t = (key: string, options?: Record<string, unknown>) => i18n.t(key, options);

const unavailable = new AppError({
  kind: 'http',
  code: 'SERVICE_UNAVAILABLE',
  status: 503,
  retryable: true,
});
const offline = new AppError({ kind: 'network', code: NETWORK_ERROR_CODE, retryable: true });
const invalid = new AppError({
  kind: 'http',
  code: 'VALIDATION_ERROR',
  status: 422,
  retryable: false,
});

type Props = ComponentProps<typeof ZoneList>;

async function renderList(props: Partial<Props> & Pick<Props, 'status'>) {
  return render(
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <ZoneList zones={[]} error={null} onRetry={jest.fn()} {...props} />
    </SafeAreaProvider>,
  );
}

function escape(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Host scroll views on screen: a FlatList inside a ScrollView would make two. */
function scrollViews() {
  return screen.root!.queryAll(
    (node) => typeof node.type === 'string' && /ScrollView/.test(node.type),
  );
}

describe('ZoneList (TG-72)', () => {
  it('says that the zones are loading, for screen readers too', async () => {
    await renderList({ status: 'loading' });

    const label = t('zones.loading');
    expect(label).not.toBe('zones.loading');
    expect(screen.getByLabelText(label)).toBeTruthy();
    expect(screen.queryByText(darkValley.name)).toBeNull();
  });

  it('shows the message of the error as an alert, with a retry that reports itself', async () => {
    const onRetry = jest.fn();
    await renderList({ status: 'error', error: unavailable, onRetry });

    expect(screen.getByRole('alert')).toHaveTextContent(
      errorMessage(i18n.t, 'SERVICE_UNAVAILABLE', true),
    );
    const retry = screen.getByRole('button', { name: t('zones.retry') });
    expect(retry.props.accessibilityHint).toBe(t('zones.retryHint'));
    await fireEvent.press(retry);

    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('shows the message of the network error, with a retry, when there is no connection', async () => {
    await renderList({ status: 'error', error: offline });

    expect(screen.getByRole('alert')).toHaveTextContent(
      errorMessage(i18n.t, NETWORK_ERROR_CODE, true),
    );
    expect(screen.getByRole('button', { name: t('zones.retry') })).toBeTruthy();
  });

  it('shows a final error without a retry button when it cannot be retried', async () => {
    await renderList({ status: 'error', error: invalid });

    expect(screen.getByRole('alert')).toHaveTextContent(
      errorMessage(i18n.t, 'VALIDATION_ERROR', false),
    );
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('shows a final generic error, without a retry button, when the error is unknown', async () => {
    await renderList({ status: 'error', error: null });

    expect(screen.getByRole('alert')).toHaveTextContent(t('errors.GENERIC_FINAL'));
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('says there are no zones within the radius when the list is empty', async () => {
    await renderList({ status: 'success', zones: [] });

    expect(t('zones.empty')).not.toBe('zones.empty');
    expect(screen.getByText(t('zones.empty'))).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('lists every zone, in the order of the API, as a named list', async () => {
    // The API order is not the alphabetical one nor the one by distance: it is kept as it comes.
    const received = [hillTop, cityPark, darkValley];
    await renderList({ status: 'success', zones: received });

    expect(screen.getByLabelText(t('zones.list.label')).props.accessibilityRole).toBe('list');
    const names = received.map((zone) => zone.name);
    const shown = screen
      .getAllByText(new RegExp(`^(${names.map(escape).join('|')})$`))
      .map((text) => text.props.children);
    expect(shown).toEqual(names);
    expect(screen.queryByText(t('zones.empty'))).toBeNull();
  });

  it('has no buttons: the zones are only read', async () => {
    await renderList({ status: 'success', zones });

    expect(screen.queryAllByRole('button')).toEqual([]);
  });

  it.each([
    ['loading', null, []],
    ['error', unavailable, []],
    ['success', null, []],
    ['success', null, zones],
  ] as const)('keeps the header in the scroll in the %s state', async (status, error, list) => {
    await renderList({
      status,
      error,
      zones: [...list],
      header: <Text>the event title</Text>,
    });

    expect(screen.getByText('the event title')).toBeTruthy();
    // One single scroll: the header scrolls with the rest, and no list sits inside a ScrollView.
    expect(scrollViews()).toHaveLength(1);
  });
});

describe('ZoneList announcements (TG-72, WCAG 4.1.3)', () => {
  afterEach(() => jest.restoreAllMocks());

  /** The announce is already a jest.fn() of the setup: only its calls are cleared. */
  function announceSpy() {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    announce.mockClear();
    return announce;
  }

  it('announces on iOS that there are no zones', async () => {
    const announce = announceSpy();

    await renderList({ status: 'success', zones: [] });

    expect(announce).toHaveBeenCalledWith(t('zones.empty'));
  });

  it('does not announce the list of zones', async () => {
    const announce = announceSpy();

    await renderList({ status: 'success', zones });

    expect(announce).not.toHaveBeenCalledWith(t('zones.empty'));
  });

  it.each(['android', 'web'] as const)(
    'does not announce explicitly on %s: the polite live region reads it',
    async (os) => {
      jest.replaceProperty(Platform, 'OS', os);
      const announce = announceSpy();

      await renderList({ status: 'success', zones: [] });

      expect(screen.getByText(t('zones.empty'))).toHaveProp('accessibilityLiveRegion', 'polite');
      expect(announce).not.toHaveBeenCalledWith(t('zones.empty'));
    },
  );

  it.each([
    ['loading', null],
    ['error', unavailable],
  ] as const)('does not say there are no zones while the list is %s', async (status, error) => {
    const announce = announceSpy();

    await renderList({ status, error, zones: [] });

    expect(announce).not.toHaveBeenCalledWith(t('zones.empty'));
    expect(screen.queryByText(t('zones.empty'))).toBeNull();
  });
});

describe('ZoneList safe areas and tab bar (TG-72)', () => {
  const insets = { top: 47, left: 12, right: 8, bottom: 34 };
  const { spacing } = buildTheme('dia');

  function inProviders(zonesShown: Props['zones'], tabBarHeight?: number) {
    return (
      <SafeAreaProvider initialMetrics={{ frame: SAFE_AREA.frame, insets }}>
        <BottomTabBarHeightContext.Provider value={tabBarHeight}>
          <ZoneList
            status="success"
            zones={zonesShown}
            error={null}
            onRetry={jest.fn()}
            topInset={60}
          />
        </BottomTabBarHeightContext.Provider>
      </SafeAreaProvider>
    );
  }

  it('keeps the zones clear of the safe areas and of the bar at the top', async () => {
    await render(inProviders(zones));

    const list = screen.getByLabelText(t('zones.list.label'));
    expect(StyleSheet.flatten(list.props.contentContainerStyle)).toMatchObject({
      paddingTop: 60 + spacing.md,
      paddingBottom: insets.bottom + spacing.md,
      paddingLeft: insets.left + spacing.md,
      paddingRight: insets.right + spacing.md,
    });
  });

  // The route is hidden from the tab bar but opens inside the (app) group: the floating bar
  // covers the bottom of the screen, so the list leaves its real height (useTabBarInset).
  it('leaves room for the floating tab bar under the last zone', async () => {
    await render(inProviders(zones, 83));

    const list = screen.getByLabelText(t('zones.list.label'));
    expect(StyleSheet.flatten(list.props.contentContainerStyle).paddingBottom).toBe(
      83 + spacing.md,
    );
  });

  it('keeps the empty message clear of the safe areas, of the top bar and of the tab bar', async () => {
    await render(inProviders([], 83));

    const styles = [];
    for (let node = screen.getByText(t('zones.empty')).parent; node; node = node.parent) {
      styles.push(StyleSheet.flatten(node.props.style ?? node.props.contentContainerStyle));
    }
    expect(styles).toContainEqual(
      expect.objectContaining({
        paddingTop: 60 + spacing.md,
        paddingBottom: 83 + spacing.md,
        paddingLeft: insets.left + spacing.md,
        paddingRight: insets.right + spacing.md,
      }),
    );
  });
});
