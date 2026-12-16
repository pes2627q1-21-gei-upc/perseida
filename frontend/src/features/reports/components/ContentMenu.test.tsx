import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { AccessibilityInfo, Platform, StyleSheet } from 'react-native';

import { makeReport } from '../../../../__mocks__/reports';
import { AppError } from '../../../shared/errors';
import { ContentMenu } from './ContentMenu';

// The call to the API has its own tests: here it is the boundary.
const mockCreateReport = jest.fn();
jest.mock('../api/reports', () => ({
  createReport: (...args: unknown[]) => mockCreateReport(...args),
}));

const CONTENT_ID = makeReport(1).content_id;
let client: QueryClient;

async function renderMenu() {
  await render(
    <QueryClientProvider client={client}>
      <ContentMenu contentType="outing" contentId={CONTENT_ID} />
    </QueryClientProvider>,
  );
}

/** The only button of the component: «Denunciar», with a flag, which opens the dialog (TG-929). */
function trigger() {
  return screen.getByRole('button', { name: 'Denunciar' });
}

async function openReportDialog() {
  await fireEvent.press(trigger());
}

beforeEach(() => {
  client = new QueryClient();
  mockCreateReport.mockReset();
  mockCreateReport.mockResolvedValue(makeReport(1));
});

afterEach(() => {
  client.clear();
  jest.restoreAllMocks();
});

describe('ContentMenu (TG-80 criteri 1, TG-929)', () => {
  it('is no longer a menu: a single button «Denunciar» with the flag and its label', async () => {
    await renderMenu();

    expect(trigger()).toBeOnTheScreen();
    expect(screen.getByText('Denunciar')).toBeOnTheScreen();
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Més accions' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Tanca el menú' })).toBeNull();
    expect(screen.queryByTestId('confirm-dialog')).toBeNull();
  });

  it('draws a flag icon with a small label, not the dots of the old menu', async () => {
    await renderMenu();

    const flags = screen.root!.queryAll(
      (node) =>
        typeof node.props.className === 'string' && node.props.className.startsWith('flag-'),
    );
    expect(flags.length).toBeGreaterThan(0);
    expect(screen.queryByTestId('gel-icon-button-icon')).toBeNull();
    const fontSize = StyleSheet.flatten(screen.getByText('Denunciar').props.style)?.fontSize;
    expect(fontSize).toBeLessThanOrEqual(12);
  });

  it('the button is a touch target of at least 44 pt (WCAG 2.5.8)', async () => {
    await renderMenu();

    const style = StyleSheet.flatten(trigger().props.style);
    expect(style.minHeight).toBeGreaterThanOrEqual(44);
    expect(style.minWidth).toBeGreaterThanOrEqual(44);
  });

  it('is aligned to the right of its container', async () => {
    await renderMenu();

    let node: ReturnType<typeof trigger> | null = trigger();
    let aligned = false;
    while (node) {
      if (StyleSheet.flatten(node.props.style)?.alignSelf === 'flex-end') aligned = true;
      node = node.parent;
    }
    expect(aligned).toBe(true);
  });

  it('does not say it is expanded: there is nothing to expand', async () => {
    await renderMenu();

    expect(trigger().props.accessibilityState?.expanded).toBeUndefined();
  });

  it('«Denunciar» opens the report dialog at once, with no panel in between', async () => {
    await renderMenu();

    await fireEvent.press(trigger());

    expect(screen.getByRole('header', { name: 'Denuncia aquest contingut' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Tanca el menú' })).toBeNull();
  });

  it('reports the content of its type and id, then closes the dialog and says it was sent', async () => {
    await renderMenu();
    await openReportDialog();
    await fireEvent.press(screen.getByRole('radio', { name: 'Brossa' }));

    await fireEvent.press(
      within(screen.getByTestId('confirm-dialog')).getByRole('button', { name: 'Denunciar' }),
    );

    await waitFor(() => expect(screen.queryByTestId('confirm-dialog')).toBeNull());
    expect(mockCreateReport).toHaveBeenCalledTimes(1);
    expect(mockCreateReport.mock.calls[0]?.[0]).toMatchObject({
      contentType: 'outing',
      contentId: CONTENT_ID,
      reason: 'spam',
    });
    // The dialog is gone: the confirmation lives next to the button, which is still there, as a live region.
    expect(screen.getByText('Denúncia enviada. Gràcies.')).toBeOnTheScreen();
    expect(trigger()).toBeOnTheScreen();
  });

  it('reads the confirmation out on iOS, where a live region is not enough', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    await renderMenu();
    await openReportDialog();
    await fireEvent.press(screen.getByRole('radio', { name: 'Brossa' }));

    await fireEvent.press(
      within(screen.getByTestId('confirm-dialog')).getByRole('button', { name: 'Denunciar' }),
    );

    await waitFor(() => expect(announce).toHaveBeenCalledWith('Denúncia enviada. Gràcies.'));
  });

  it('cancelling closes the dialog and says nothing was sent', async () => {
    await renderMenu();
    await openReportDialog();

    await fireEvent.press(screen.getByRole('button', { name: 'Cancel·la' }));

    expect(screen.queryByTestId('confirm-dialog')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(mockCreateReport).not.toHaveBeenCalled();
    expect(trigger()).toBeOnTheScreen();
  });

  it('keeps the dialog open with the reason of the error when the server refuses', async () => {
    mockCreateReport.mockRejectedValue(
      new AppError({ kind: 'http', code: 'ALREADY_REPORTED', status: 409, retryable: false }),
    );
    await renderMenu();
    await openReportDialog();
    await fireEvent.press(screen.getByRole('radio', { name: 'Brossa' }));

    await fireEvent.press(
      within(screen.getByTestId('confirm-dialog')).getByRole('button', { name: 'Denunciar' }),
    );

    expect(await screen.findByText('Ja has denunciat aquest contingut.')).toBeOnTheScreen();
    expect(screen.queryByText('Denúncia enviada. Gràcies.')).toBeNull();
  });

  it('hides the button from the screen reader, but not from the screen, when hiddenFromScreenReader is set', async () => {
    await render(
      <QueryClientProvider client={client}>
        <ContentMenu contentType="outing" contentId={CONTENT_ID} hiddenFromScreenReader />
      </QueryClientProvider>,
    );

    expect(screen.queryByRole('button', { name: 'Denunciar' })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Denunciar', includeHiddenElements: true }),
    ).toBeOnTheScreen();
  });

  it('opens the dialog when asked from outside (reportRequest grows), once', async () => {
    const menu = (request: number) => (
      <QueryClientProvider client={client}>
        <ContentMenu contentType="outing" contentId={CONTENT_ID} reportRequest={request} />
      </QueryClientProvider>
    );
    const view = await render(menu(0));
    expect(screen.queryByTestId('confirm-dialog')).toBeNull();

    await view.rerender(menu(1));

    expect(screen.getByRole('header', { name: 'Denuncia aquest contingut' })).toBeOnTheScreen();
  });
});

describe('ContentMenu, after the report is sent (TG-80 criteri 1)', () => {
  async function sendReport() {
    await openReportDialog();
    await fireEvent.press(screen.getByRole('radio', { name: 'Brossa' }));
    await fireEvent.press(
      within(screen.getByTestId('confirm-dialog')).getByRole('button', { name: 'Denunciar' }),
    );
    await screen.findByText('Denúncia enviada. Gràcies.');
  }

  it('announces the confirmation with one mechanism: a polite live region, not also an alert (Android reads both twice)', async () => {
    await renderMenu();
    await sendReport();

    const notice = screen.getByText('Denúncia enviada. Gràcies.');
    expect(notice.props.accessibilityLiveRegion).toBe('polite');
    expect(notice.props.accessibilityRole).toBeUndefined();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('does not open the dialog again for the same content while the confirmation is shown', async () => {
    const menu = (request: number) => (
      <QueryClientProvider client={client}>
        <ContentMenu contentType="outing" contentId={CONTENT_ID} reportRequest={request} />
      </QueryClientProvider>
    );
    const view = await render(menu(0));
    await fireEvent.press(trigger());
    await fireEvent.press(screen.getByRole('radio', { name: 'Brossa' }));
    await fireEvent.press(
      within(screen.getByTestId('confirm-dialog')).getByRole('button', { name: 'Denunciar' }),
    );
    await screen.findByText('Denúncia enviada. Gràcies.');

    // The long press or the action of the screen reader ask for the dialog again.
    await view.rerender(menu(1));

    expect(screen.queryByTestId('confirm-dialog')).toBeNull();
    expect(screen.getByText('Denúncia enviada. Gràcies.')).toBeOnTheScreen();
  });

  it('once sent, the flag is disabled: pressing it does not open the dialog', async () => {
    await renderMenu();
    await sendReport();

    expect(trigger()).toBeDisabled();
    await fireEvent.press(trigger());

    expect(screen.queryByTestId('confirm-dialog')).toBeNull();
    expect(screen.getByText('Denúncia enviada. Gràcies.')).toBeOnTheScreen();
  });

  it('before sending, the flag is enabled', async () => {
    await renderMenu();

    expect(trigger()).toBeEnabled();
  });
});
