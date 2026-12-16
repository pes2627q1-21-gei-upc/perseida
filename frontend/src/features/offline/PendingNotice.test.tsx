/**
 * TG-66 #794 (PR 5b): the notice that there are operations waiting or failed, which opens their
 * screen, and the toast of a conflict.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { createFakeOutbox, makeEntry } from '../../../__mocks__/outboxEntries';
import i18n from '../../shared/i18n';
import { touch } from '../../shared/theme';
import { PendingNotice } from './PendingNotice';

const mockOutbox = createFakeOutbox();
jest.mock('../../shared/offline/outbox', () => ({
  list: (userId: string) => mockOutbox.list(userId),
  subscribe: (listener: () => void) => mockOutbox.subscribe(listener),
}));

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  router: { push: (href: string) => mockPush(href) },
  useRouter: () => ({ push: (href: string) => mockPush(href) }),
}));

const mockShowToast = jest.fn();
jest.mock('../../shared/ui/Toast', () => ({
  showToast: (text: string) => mockShowToast(text),
}));

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

const pendingText = (count: number) => i18n.t('offline.pending.noticePending', { count });
const failedText = (count: number) => i18n.t('offline.pending.noticeFailed', { count });

async function renderNotice(initialMetrics = SAFE_AREA) {
  const view = await render(
    <SafeAreaProvider initialMetrics={initialMetrics}>
      <PendingNotice userId="u1" />
    </SafeAreaProvider>,
  );
  await act(async () => undefined);
  return view;
}

type Json = { props: Record<string, unknown>; children: (Json | string)[] | null };

function findStyle(
  node: Json | Json[] | string | null,
  matches: (style: ViewStyle) => boolean,
): ViewStyle | undefined {
  if (node === null || typeof node === 'string') return undefined;
  if (Array.isArray(node)) {
    for (const child of node) {
      const style = findStyle(child, matches);
      if (style) return style;
    }
    return undefined;
  }

  const style = StyleSheet.flatten(node.props.style as StyleProp<ViewStyle>);
  if (style && matches(style)) return style;

  for (const child of node.children ?? []) {
    const childStyle = findStyle(child, matches);
    if (childStyle) return childStyle;
  }
  return undefined;
}

/** The polite live regions of the tree. */
function politeRegions(node: Json | Json[] | string | null): Json[] {
  if (node === null || typeof node === 'string') return [];
  if (Array.isArray(node)) return node.flatMap(politeRegions);
  const own = node.props.accessibilityLiveRegion === 'polite' ? [node] : [];
  return [...own, ...(node.children ?? []).flatMap(politeRegions)];
}

const regions = () => politeRegions(screen.toJSON() as unknown as Json);

beforeEach(() => {
  mockOutbox.entries = [];
  mockOutbox.listeners.clear();
  jest.clearAllMocks();
});

describe('PendingNotice (TG-66 #794)', () => {
  it('keeps its status live region available before and after the notice appears', async () => {
    await renderNotice();

    const initialStatus = screen.getByTestId('pending-notice-status');
    expect(initialStatus.props.role).toBe('status');
    expect(initialStatus.props.accessibilityLiveRegion).toBe('polite');
    expect(initialStatus.parent?.props.testID).not.toBe('glass-panel');
    expect(initialStatus).toBeOnTheScreen();
    expect(initialStatus).not.toHaveTextContent(/\S/);

    mockOutbox.entries = [makeEntry()];
    await act(async () => mockOutbox.emit());

    const statuses = screen.getAllByTestId('pending-notice-status');
    expect(statuses).toHaveLength(1);
    expect(statuses[0].props.role).toBe('status');
    expect(statuses[0].parent?.props.testID).not.toBe('glass-panel');
    expect(statuses[0]).toHaveTextContent(pendingText(1));
  });

  it('styles the status message with body typography and an explicit text color', async () => {
    mockOutbox.entries = [makeEntry()];

    await renderNotice();

    const status = screen.getByTestId('pending-notice-status');
    const text = within(status).getByText(pendingText(1));
    const style = StyleSheet.flatten(text.props.style);
    expect(style?.fontFamily).toBeTruthy();
    expect(style?.fontSize).toBeGreaterThan(0);
    expect(typeof style?.color).toBe('string');
  });

  it('keeps the live status visually hidden without removing it from the accessibility tree', async () => {
    await renderNotice();

    const style = StyleSheet.flatten(screen.getByTestId('pending-notice-status').props.style);
    expect(style).toMatchObject({
      position: 'absolute',
      left: 0,
      top: 0,
      width: 1,
      height: 1,
      overflow: 'hidden',
    });
  });

  it('places the visible notice inside the safe area with spacing around it', async () => {
    mockOutbox.entries = [makeEntry()];
    await renderNotice({
      ...SAFE_AREA,
      insets: { top: 12, left: 7, right: 9, bottom: 0 },
    });

    const panelStyle = findStyle(
      screen.toJSON() as unknown as Json,
      (style) =>
        style.paddingTop !== undefined &&
        style.paddingLeft !== undefined &&
        style.paddingRight !== undefined &&
        style.paddingBottom !== undefined,
    );

    expect(panelStyle).toBeDefined();
    expect(panelStyle?.paddingTop).toBeGreaterThan(12);
    expect(panelStyle?.paddingLeft).toBeGreaterThan(7);
    expect(panelStyle?.paddingRight).toBeGreaterThan(9);
    expect(panelStyle?.paddingBottom).toBeGreaterThan(0);
  });

  it('lets wrapped content use the remaining layout space', async () => {
    await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA}>
        <PendingNotice userId="u1">
          <View testID="pending-notice-child" />
        </PendingNotice>
      </SafeAreaProvider>,
    );

    const child = screen.getByTestId('pending-notice-child');
    const rootStyle = StyleSheet.flatten(child.parent?.props.style);
    expect(rootStyle?.flex).toBe(1);
  });

  it('shows no button nor text without operations, but keeps its polite live region', async () => {
    await renderNotice();

    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByText(/.+/)).toBeNull();
    expect(regions()).toHaveLength(1);
  });

  it('counts the pending operations, and says nothing about failed ones', async () => {
    mockOutbox.entries = [makeEntry({ id: 1 }), makeEntry({ id: 2, kind: 'post.create' })];

    await renderNotice();

    const button = await screen.findByRole('button', { name: 'Veure els pendents' });
    expect(screen.getByTestId('pending-notice-status')).toHaveTextContent(pendingText(2));
    expect(within(button).queryByText(pendingText(2), { exact: false })).toBeNull();
    expect(screen.queryByText(failedText(0), { exact: false })).toBeNull();
    expect(regions()).toHaveLength(1);
  });

  it('counts the failed operations, and says nothing about pending ones', async () => {
    mockOutbox.entries = [makeEntry({ id: 1, status: 'failed', errorCode: 'STALE_WRITE' })];

    await renderNotice();

    const button = await screen.findByRole('button', { name: 'Veure els pendents' });
    expect(screen.getByTestId('pending-notice-status')).toHaveTextContent(failedText(1));
    expect(within(button).queryByText(failedText(1), { exact: false })).toBeNull();
    expect(screen.queryByText(pendingText(0), { exact: false })).toBeNull();
  });

  it('says both when there are pending and failed operations', async () => {
    mockOutbox.entries = [
      makeEntry({ id: 1 }),
      makeEntry({ id: 2, status: 'failed', errorCode: 'POST_NOT_FOUND' }),
      makeEntry({ id: 3, status: 'failed', errorCode: 'POST_NOT_FOUND' }),
    ];

    await renderNotice();

    const button = await screen.findByRole('button', { name: 'Veure els pendents' });
    const status = screen.getByTestId('pending-notice-status');
    expect(within(status).getByText(pendingText(1), { exact: false })).toBeOnTheScreen();
    expect(within(status).getByText(failedText(2), { exact: false })).toBeOnTheScreen();
    expect(within(button).queryByText(pendingText(1), { exact: false })).toBeNull();
  });

  it('is a touch target of at least 48 dp that opens the screen of the pending operations', async () => {
    mockOutbox.entries = [makeEntry()];
    await renderNotice();

    const button = await screen.findByRole('button', { name: 'Veure els pendents' });
    expect(StyleSheet.flatten(button.props.style).minHeight).toBeGreaterThanOrEqual(touch.min);
    expect(mockPush).not.toHaveBeenCalled();
    await fireEvent.press(button);

    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith('/pending');
  });

  it('shows nothing for a chat message: the conversation already shows it', async () => {
    mockOutbox.entries = [makeEntry({ kind: 'chat.message' })];

    await renderNotice();

    expect(screen.queryByRole('button')).toBeNull();
  });

  it('disappears when the outbox is emptied', async () => {
    mockOutbox.entries = [makeEntry()];
    await renderNotice();
    await screen.findByRole('button', { name: 'Veure els pendents' });

    mockOutbox.entries = [];
    await act(async () => mockOutbox.emit());

    await waitFor(() => expect(screen.queryByRole('button')).toBeNull());
  });

  it('shows the toast of a conflict when a write is stale, and only then', async () => {
    await renderNotice();
    const entry = makeEntry({ kind: 'outing.update' });

    await act(async () => mockOutbox.emit({ type: 'changed' }));
    await act(async () => mockOutbox.emit({ type: 'failed', entry }));
    await act(async () => mockOutbox.emit({ type: 'sent', entry, ack: null }));
    expect(mockShowToast).not.toHaveBeenCalled();

    await act(async () => mockOutbox.emit({ type: 'stale', entry, current: {} }));

    expect(mockShowToast).toHaveBeenCalledTimes(1);
    expect(mockShowToast).toHaveBeenCalledWith(i18n.t('offline.conflict'));
  });

  it('stops listening when it unmounts', async () => {
    const view = await renderNotice();

    await view.unmount();

    expect(mockOutbox.listeners.size).toBe(0);
  });
});
