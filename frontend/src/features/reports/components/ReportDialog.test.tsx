import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { AccessibilityInfo, Platform, StyleSheet } from 'react-native';

import { makeReport } from '../../../../__mocks__/reports';
import { AppError } from '../../../shared/errors';
import { ReportDialog } from './ReportDialog';

// The call to the API has its own tests: here it is the boundary.
const mockCreateReport = jest.fn();
jest.mock('../api/reports', () => ({
  createReport: (...args: unknown[]) => mockCreateReport(...args),
}));

const CONTENT_ID = makeReport(1).content_id;
let client: QueryClient;

function failure(code: string, status: number, retryable = false) {
  return new AppError({ kind: 'http', code, status, retryable });
}

async function renderDialog(contentType: 'post' | 'chat_message' = 'post') {
  const onClose = jest.fn();
  const onReported = jest.fn();
  await render(
    <QueryClientProvider client={client}>
      <ReportDialog
        contentType={contentType}
        contentId={CONTENT_ID}
        onClose={onClose}
        onReported={onReported}
      />
    </QueryClientProvider>,
  );
  return { onClose, onReported };
}

function confirmButton() {
  return within(screen.getByTestId('confirm-dialog')).getByRole('button', { name: 'Denunciar' });
}

function chip(reason: string) {
  return screen.getByRole('radio', { name: reason });
}

async function choose(reason: string) {
  await fireEvent.press(chip(reason));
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

describe('ReportDialog, what it shows (TG-80 criteri 1)', () => {
  it('is a modal dialog titled «Denuncia aquest contingut» with its message', async () => {
    await renderDialog();

    expect(screen.getByRole('header', { name: 'Denuncia aquest contingut' })).toBeOnTheScreen();
    expect(screen.getByText("Ho revisarà l'equip de moderació.")).toBeOnTheScreen();
    expect(screen.getByTestId('confirm-dialog').props.accessibilityViewIsModal).toBe(true);
  });

  it('offers the four reasons as a radio group named «Motiu de la denúncia» (WCAG 1.3.1, 4.1.2)', async () => {
    await renderDialog();

    const group = screen.getByLabelText('Motiu de la denúncia');
    expect(group.props.accessibilityRole).toBe('radiogroup');
    const chips = within(group).getAllByRole('radio');
    expect(chips.map((each) => each.props.accessibilityLabel)).toEqual([
      'Brossa',
      'Assetjament',
      'Contingut ofensiu',
      'Altre motiu',
    ]);
    // Nothing is chosen for the person: the reason is theirs.
    chips.forEach((each) => expect(each.props.accessibilityState.checked).toBe(false));
  });

  it('has an optional field «Detalls (opcional)» of at most 500 characters', async () => {
    await renderDialog();

    const field = screen.getByLabelText('Detalls (opcional)');
    expect(field.props.maxLength).toBe(500);
    expect(field.props.value ?? '').toBe('');
  });

  it('shows the focus ring on the details field while it has the focus (WCAG 2.4.7)', async () => {
    await renderDialog();
    const border = () => {
      const style = StyleSheet.flatten(screen.getByLabelText('Detalls (opcional)').props.style);
      return { width: style.borderWidth, color: style.borderColor };
    };
    const resting = border();

    await fireEvent(screen.getByLabelText('Detalls (opcional)'), 'focus');
    const focused = border();
    expect(focused.width).toBeGreaterThan(resting.width);
    expect(focused.color).not.toBe(resting.color);

    await fireEvent(screen.getByLabelText('Detalls (opcional)'), 'blur');
    expect(border()).toEqual(resting);
  });

  it('has the buttons «Denunciar» and «Cancel·la»', async () => {
    await renderDialog();

    expect(confirmButton()).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Cancel·la' })).toBeOnTheScreen();
  });
});

describe('ReportDialog, choosing the reason (TG-80 criteri 1)', () => {
  it('cannot be confirmed until a reason is chosen, and then it can', async () => {
    await renderDialog();
    expect(confirmButton().props.accessibilityState.disabled).toBe(true);

    await fireEvent.press(confirmButton());
    expect(mockCreateReport).not.toHaveBeenCalled();

    await choose('Brossa');

    expect(confirmButton().props.accessibilityState.disabled).toBe(false);
  });

  it('marks only the chosen reason as checked and moves the mark when another is chosen', async () => {
    await renderDialog();

    await choose('Assetjament');
    expect(chip('Assetjament').props.accessibilityState.checked).toBe(true);

    await choose('Altre motiu');

    expect(chip('Altre motiu').props.accessibilityState.checked).toBe(true);
    expect(chip('Assetjament').props.accessibilityState.checked).toBe(false);
    expect(screen.getAllByRole('radio', { checked: true })).toHaveLength(1);
  });
});

describe('ReportDialog, sending (TG-80 criteri 1)', () => {
  it.each([
    ['Brossa', 'spam'],
    ['Assetjament', 'harassment'],
    ['Contingut ofensiu', 'offensive'],
    ['Altre motiu', 'other'],
  ])(
    'sends the reason «%s» as %s with the type and the id of the content',
    async (label, reason) => {
      await renderDialog('chat_message');
      await choose(label);

      await fireEvent.press(confirmButton());

      await waitFor(() => expect(mockCreateReport).toHaveBeenCalledTimes(1));
      expect(mockCreateReport.mock.calls[0]?.[0]).toMatchObject({
        contentType: 'chat_message',
        contentId: CONTENT_ID,
        reason,
      });
    },
  );

  it('sends the details when the person wrote them', async () => {
    await renderDialog();
    await choose('Contingut ofensiu');
    await fireEvent.changeText(screen.getByLabelText('Detalls (opcional)'), 'Insulta els altres');

    await fireEvent.press(confirmButton());

    await waitFor(() => expect(mockCreateReport).toHaveBeenCalledTimes(1));
    expect(mockCreateReport.mock.calls[0]?.[0]).toEqual({
      contentType: 'post',
      contentId: CONTENT_ID,
      reason: 'offensive',
      details: 'Insulta els altres',
    });
  });

  it('does not send the details when the field is empty', async () => {
    await renderDialog();
    await choose('Brossa');

    await fireEvent.press(confirmButton());

    await waitFor(() => expect(mockCreateReport).toHaveBeenCalledTimes(1));
    expect(mockCreateReport.mock.calls[0]?.[0].details).toBeUndefined();
  });

  it('closes and tells the parent it was sent, once the report is accepted', async () => {
    const { onClose, onReported } = await renderDialog();
    await choose('Brossa');

    await fireEvent.press(confirmButton());

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(onReported).toHaveBeenCalledTimes(1);
  });

  it('is busy while it is sent and ignores new taps', async () => {
    let accept: (report: unknown) => void = () => {};
    mockCreateReport.mockReturnValue(new Promise((resolve) => (accept = resolve)));
    const { onClose } = await renderDialog();
    await choose('Brossa');

    await fireEvent.press(confirmButton());

    await waitFor(() => expect(confirmButton().props.accessibilityState.busy).toBe(true));
    await fireEvent.press(confirmButton());
    expect(mockCreateReport).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();

    accept(makeReport(1));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('cancels without sending anything', async () => {
    const { onClose, onReported } = await renderDialog();
    await choose('Brossa');

    await fireEvent.press(screen.getByRole('button', { name: 'Cancel·la' }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onReported).not.toHaveBeenCalled();
    expect(mockCreateReport).not.toHaveBeenCalled();
  });

  it('closes with the back button of the system or Escape on the web', async () => {
    const { onClose } = await renderDialog();

    fireEvent(screen.getByTestId('confirm-dialog-modal'), 'requestClose');

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mockCreateReport).not.toHaveBeenCalled();
  });
});

describe('ReportDialog, when the server refuses (TG-80 criteri 1)', () => {
  it.each([
    [failure('ALREADY_REPORTED', 409), 'Ja has denunciat aquest contingut.'],
    [failure('REPORTED_CONTENT_NOT_FOUND', 404), 'Aquest contingut ja no existeix.'],
    [failure('CANNOT_REPORT_OWN_CONTENT', 422), 'No pots denunciar el teu propi contingut.'],
    [failure('REPORT_DETAILS_TOO_LONG', 422), 'Els detalls no poden passar de 500 caràcters.'],
    [
      failure('DATABASE_UNAVAILABLE', 503, true),
      "El servei no està disponible ara mateix. Torna-ho a provar d'aquí a una estona.",
    ],
    [failure('VALIDATION_ERROR', 422), 'Revisa les dades introduïdes.'],
    // TG-786: límit de denúncies per usuària.
    [
      failure('RATE_LIMITED', 429, true),
      'Hi ha molta activitat ara mateix. Espera una mica i torna-ho a provar.',
    ],
  ])('says %p inside the dialog, as an alert, and keeps it open', async (error, message) => {
    mockCreateReport.mockRejectedValue(error);
    const { onClose, onReported } = await renderDialog();
    await choose('Assetjament');
    await fireEvent.changeText(screen.getByLabelText('Detalls (opcional)'), 'Em molesta');

    await fireEvent.press(confirmButton());

    const alert = await screen.findByRole('alert');
    expect(within(screen.getByTestId('confirm-dialog')).getByRole('alert')).toBe(alert);
    expect(alert).toHaveTextContent(message);
    // The dialog stays and keeps what the person had written.
    expect(onClose).not.toHaveBeenCalled();
    expect(onReported).not.toHaveBeenCalled();
    expect(chip('Assetjament').props.accessibilityState.checked).toBe(true);
    expect(screen.getByLabelText('Detalls (opcional)').props.value).toBe('Em molesta');
    // And the button is not busy any more.
    expect(confirmButton().props.accessibilityState.busy).toBe(false);
  });

  it('is a polite live region, so TalkBack reads the error out on Android (WCAG 4.1.3)', async () => {
    mockCreateReport.mockRejectedValue(failure('ALREADY_REPORTED', 409));
    await renderDialog();
    await choose('Brossa');

    await fireEvent.press(confirmButton());

    expect((await screen.findByRole('alert')).props.accessibilityLiveRegion).toBe('polite');
  });

  it('reads the error out on iOS, where a live region is not enough (WCAG 4.1.3)', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    mockCreateReport.mockRejectedValue(failure('ALREADY_REPORTED', 409));
    await renderDialog();
    await choose('Brossa');

    await fireEvent.press(confirmButton());

    await waitFor(() =>
      expect(announce).toHaveBeenCalledWith('Ja has denunciat aquest contingut.'),
    );
  });

  it('never shows the raw code to the person', async () => {
    mockCreateReport.mockRejectedValue(failure('ALREADY_REPORTED', 409));
    await renderDialog();
    await choose('Brossa');

    await fireEvent.press(confirmButton());

    await screen.findByRole('alert');
    expect(screen.queryByText(/ALREADY_REPORTED/)).toBeNull();
  });

  it('lets the person try again after a transient error, with the same choice', async () => {
    mockCreateReport
      .mockRejectedValueOnce(failure('NETWORK_ERROR', 0, true))
      .mockResolvedValueOnce(makeReport(1));
    const { onClose, onReported } = await renderDialog();
    await choose('Brossa');
    await fireEvent.changeText(screen.getByLabelText('Detalls (opcional)'), 'Anunci repetit');

    await fireEvent.press(confirmButton());
    await screen.findByRole('alert');
    await fireEvent.press(confirmButton());

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(onReported).toHaveBeenCalledTimes(1);
    expect(mockCreateReport).toHaveBeenCalledTimes(2);
    expect(mockCreateReport.mock.calls[1]?.[0]).toEqual(mockCreateReport.mock.calls[0]?.[0]);
  });

  it('removes the error of the earlier try as soon as a new one starts', async () => {
    let accept: (report: unknown) => void = () => {};
    mockCreateReport
      .mockRejectedValueOnce(failure('NETWORK_ERROR', 0, true))
      .mockReturnValueOnce(new Promise((resolve) => (accept = resolve)));
    await renderDialog();
    await choose('Brossa');

    await fireEvent.press(confirmButton());
    await screen.findByRole('alert');
    await fireEvent.press(confirmButton());

    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    accept(makeReport(1));
  });
});
