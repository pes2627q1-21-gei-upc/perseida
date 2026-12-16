import { fireEvent, render, screen } from '@testing-library/react-native';
import type { ComponentProps } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AppError, errorMessage } from '../errors';
import i18n from '../i18n';
import { buildTheme } from '../theme';
import { StatefulGlassList } from './StatefulGlassList';

interface Thing {
  uid: string;
  name: string;
}

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

const texts = {
  loadingLabel: 'Carregant coses',
  retry: 'Torna-ho a provar',
  retryHint: 'Torna a demanar les coses',
  empty: 'No hi ha cap cosa',
  listLabel: 'Llista de coses',
};

const things: Thing[] = [
  { uid: 'b', name: 'Beta' },
  { uid: 'a', name: 'Alfa' },
  { uid: 'c', name: 'Gamma' },
];

const transient = new AppError({
  kind: 'http',
  code: 'SERVICE_UNAVAILABLE',
  status: 503,
  retryable: true,
});
const final = new AppError({
  kind: 'http',
  code: 'VALIDATION_ERROR',
  status: 422,
  retryable: false,
});

type Props = ComponentProps<typeof StatefulGlassList<Thing>>;
type Given = Partial<Props> & Pick<Props, 'status'>;

function build(props: Given, metrics = SAFE_AREA) {
  return (
    <SafeAreaProvider initialMetrics={metrics}>
      <StatefulGlassList<Thing>
        items={[]}
        error={null}
        onRetry={jest.fn()}
        renderItem={(item) => <Text>{item.name}</Text>}
        keyExtractor={(item) => item.uid}
        texts={texts}
        bottomInset={0}
        {...props}
      />
    </SafeAreaProvider>
  );
}

async function renderList(props: Given, metrics = SAFE_AREA) {
  return render(build(props, metrics));
}

const header = <Text>Capçalera</Text>;
// RNTL 14 has no UNSAFE_*: the scroll of the states is the node that has this prop.
function scrollPadding() {
  const [scroll] = screen.root!.queryAll((node) => node.props.contentContainerStyle != null);
  return StyleSheet.flatten(scroll.props.contentContainerStyle);
}

const NAMES = /^(Alfa|Beta|Gamma)$/;

describe('StatefulGlassList (TG-72)', () => {
  it('says that the items are loading, for screen readers too', async () => {
    await renderList({ status: 'loading' });

    expect(screen.getByLabelText(texts.loadingLabel)).toBeTruthy();
    expect(screen.queryByText(texts.empty)).toBeNull();
  });

  it('shows the message of the error code as an alert', async () => {
    await renderList({ status: 'error', error: transient });

    expect(screen.getByRole('alert')).toHaveTextContent(
      errorMessage(i18n.t, 'SERVICE_UNAVAILABLE', true),
    );
  });

  it('offers to try again when the error is retryable, and reports the retry', async () => {
    const onRetry = jest.fn();
    await renderList({ status: 'error', error: transient, onRetry });

    const retry = screen.getByRole('button', { name: texts.retry });
    expect(retry.props.accessibilityHint).toBe(texts.retryHint);
    await fireEvent.press(retry);

    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('shows a final error without a retry button when the error is not retryable', async () => {
    await renderList({ status: 'error', error: final });

    expect(screen.getByRole('alert')).toHaveTextContent(
      errorMessage(i18n.t, 'VALIDATION_ERROR', false),
    );
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('shows the generic final error, without a retry button, when there is no error', async () => {
    await renderList({ status: 'error', error: null });

    expect(screen.getByRole('alert')).toHaveTextContent(i18n.t('errors.GENERIC_FINAL'));
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('says the list is empty, as a polite live region', async () => {
    await renderList({ status: 'success', items: [] });

    expect(screen.getByText(texts.empty)).toHaveProp('accessibilityLiveRegion', 'polite');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByLabelText(texts.listLabel)).toBeNull();
  });

  it('lists the items in the order received, as a named list', async () => {
    await renderList({ status: 'success', items: things });

    expect(screen.getByLabelText(texts.listLabel).props.accessibilityRole).toBe('list');
    const shown = screen.getAllByText(NAMES).map((text) => text.props.children);
    expect(shown).toEqual(['Beta', 'Alfa', 'Gamma']);
    expect(screen.queryByText(texts.empty)).toBeNull();
  });

  it('puts every item on a glass panel added by the list itself', async () => {
    const plain = jest.fn((item: Thing) => <Text>{item.name}</Text>);
    await renderList({ status: 'success', items: things, renderItem: plain });

    // renderItem only returns a bare Text: whatever wraps it comes from the list.
    for (const thing of things) {
      expect(screen.getByText(thing.name).parent?.parent).toBeTruthy();
      expect(screen.getByText(thing.name).parent?.type).not.toBe('RCTScrollView');
    }
    expect(plain).toHaveBeenCalledTimes(things.length);
  });

  it('uses the keyExtractor of the caller with its own item type', async () => {
    const keyExtractor = jest.fn((item: Thing) => item.uid);
    await renderList({ status: 'success', items: things, keyExtractor });

    expect(keyExtractor).toHaveBeenCalledWith(things[0], expect.any(Number));
    expect(screen.getAllByText(NAMES)).toHaveLength(3);
  });

  const headerStates: [Props['status'], Partial<Props>][] = [
    ['loading', {}],
    ['error', { error: transient }],
    ['success', { items: [] }],
    ['success', { items: things }],
  ];

  it.each(headerStates)('shows the header in the state %s', async (status, extra) => {
    await renderList({ status, header, ...extra });

    expect(screen.getByText('Capçalera')).toBeTruthy();
  });

  it('shows no header when none is given', async () => {
    await renderList({ status: 'success', items: things });

    expect(screen.queryByText('Capçalera')).toBeNull();
  });
});

describe('StatefulGlassList announcements (WCAG 4.1.3)', () => {
  afterEach(() => jest.restoreAllMocks());

  function announceSpy() {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    announce.mockClear();
    return announce;
  }

  it('announces the empty text on iOS', async () => {
    const announce = announceSpy();

    await renderList({ status: 'success', items: [] });

    expect(announce).toHaveBeenCalledWith(texts.empty);
  });

  it('does not announce the empty text when there are items', async () => {
    const announce = announceSpy();

    await renderList({ status: 'success', items: things });

    expect(announce).not.toHaveBeenCalledWith(texts.empty);
  });

  it.each(['android', 'web'] as const)(
    'does not announce explicitly on %s: the live region reads it',
    async (os) => {
      jest.replaceProperty(Platform, 'OS', os);
      const announce = announceSpy();

      await renderList({ status: 'success', items: [] });

      expect(announce).not.toHaveBeenCalledWith(texts.empty);
    },
  );

  it.each([
    ['loading', null],
    ['error', transient],
  ] as const)('does not say it is empty while the list is %s', async (status, error) => {
    const announce = announceSpy();

    await renderList({ status, error });

    expect(announce).not.toHaveBeenCalledWith(texts.empty);
    expect(screen.queryByText(texts.empty)).toBeNull();
  });

  it('announces once the loading ends with no items', async () => {
    const announce = announceSpy();
    const { rerender } = await render(build({ status: 'loading' }));
    expect(announce).not.toHaveBeenCalledWith(texts.empty);

    await rerender(build({ status: 'success' }));

    expect(announce).toHaveBeenCalledWith(texts.empty);
  });

  it('announces again when the empty text changes', async () => {
    const announce = announceSpy();
    const { rerender } = await render(build({ status: 'success' }));

    await rerender(build({ status: 'success', texts: { ...texts, empty: 'Res per aquí' } }));

    expect(announce).toHaveBeenCalledWith('Res per aquí');
  });
});

describe('StatefulGlassList margins', () => {
  const insets = { top: 47, left: 12, right: 8, bottom: 34 };
  const metrics = { frame: SAFE_AREA.frame, insets };
  const { spacing } = buildTheme('dia');

  it('keeps the items clear of the safe areas, the bar at the top and the bottom inset', async () => {
    await renderList({ status: 'success', items: things, topInset: 60, bottomInset: 80 }, metrics);

    const list = screen.getByLabelText(texts.listLabel);
    expect(StyleSheet.flatten(list.props.contentContainerStyle)).toMatchObject({
      paddingTop: 60 + spacing.md,
      paddingBottom: 80 + spacing.md,
      paddingLeft: insets.left + spacing.md,
      paddingRight: insets.right + spacing.md,
      maxWidth: expect.any(Number),
    });
  });

  it('has no extra top margin by default', async () => {
    await renderList({ status: 'success', items: things }, metrics);

    const list = screen.getByLabelText(texts.listLabel);
    expect(StyleSheet.flatten(list.props.contentContainerStyle)).toMatchObject({
      paddingTop: spacing.md,
    });
  });

  const stateProps: [Props['status'], Partial<Props>][] = [
    ['loading', {}],
    ['error', { error: transient }],
    ['success', { items: [] }],
  ];

  it.each(stateProps)('keeps the %s state clear of the same margins', async (status, extra) => {
    await renderList({ status, topInset: 60, bottomInset: 80, ...extra }, metrics);

    expect(scrollPadding()).toMatchObject({
      paddingTop: 60 + spacing.md,
      paddingBottom: 80 + spacing.md,
      paddingLeft: insets.left + spacing.md,
      paddingRight: insets.right + spacing.md,
    });
  });

  it('does not nest a list inside a scroll view in the loading, error and empty states', async () => {
    await renderList({ status: 'success', items: [], header });

    // Only a FlatList takes `renderItem`: none is inside the scroll of the state.
    expect(screen.root!.queryAll((node) => node.props.renderItem != null)).toEqual([]);
    expect(screen.queryByLabelText(texts.listLabel)).toBeNull();
  });
});
