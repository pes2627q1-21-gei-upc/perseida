import { fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, Platform } from 'react-native';

import { MapStatus } from './MapStatus';

beforeEach(() => jest.clearAllMocks());
afterEach(() => jest.restoreAllMocks());

describe('MapStatus', () => {
  // The panel of a reminder whose event no longer exists appears on its own, after a tap on a
  // notification: the screen reader focus must land on it, not stay on whatever was behind.
  it('moves the screen reader focus to the dismissible error when it appears', async () => {
    const focus = jest
      .spyOn(AccessibilityInfo, 'sendAccessibilityEvent')
      .mockImplementation(() => undefined);

    await render(<MapStatus state="error" code="EVENT_NOT_FOUND" onDismiss={jest.fn()} />);

    expect(focus).toHaveBeenCalledTimes(1);
    expect(focus).toHaveBeenCalledWith(expect.anything(), 'focus');
  });

  it('on the web the error takes the focus itself, without native accessibility events', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    const focus = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent');

    await render(<MapStatus state="error" code="EVENT_NOT_FOUND" onDismiss={jest.fn()} />);

    expect(focus).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toBeTruthy();
  });

  it('says the event of a reminder is no longer available with its own error code', async () => {
    await render(
      <MapStatus state="error" code="REMINDER_EVENT_UNAVAILABLE" onDismiss={jest.fn()} />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('Aquest esdeveniment ja no està disponible.');
  });

  it('shows the given message instead of the one of the code', async () => {
    await render(
      <MapStatus
        state="error"
        code="EVENT_NOT_FOUND"
        message="This one is shown"
        onDismiss={jest.fn()}
      />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('This one is shown');
    expect(screen.queryByText('Aquest esdeveniment ja no existeix.')).toBeNull();
  });

  it('leaves the focus alone for the other errors', async () => {
    const focus = jest
      .spyOn(AccessibilityInfo, 'sendAccessibilityEvent')
      .mockImplementation(() => undefined);

    await render(<MapStatus state="error" code="INTERNAL_ERROR" onRetry={jest.fn()} />);

    expect(focus).not.toHaveBeenCalled();
  });

  it('shows that the events are loading, for screen readers too (criterion 5)', async () => {
    await render(<MapStatus state="loading" />);

    expect(screen.getByLabelText('Carregant esdeveniments')).toBeTruthy();
  });

  it('shows the empty message it is given (criterion 5)', async () => {
    await render(<MapStatus state="empty" message="Ara mateix no hi ha cap esdeveniment actiu." />);

    expect(screen.getByText('Ara mateix no hi ha cap esdeveniment actiu.')).toBeTruthy();
  });

  it('shows the error as an alert, with a retry button for transient errors (criterion 5)', async () => {
    const onRetry = jest.fn();
    await render(<MapStatus state="error" code="INTERNAL_ERROR" onRetry={onRetry} />);

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Alguna cosa ha anat malament. Torna-ho a provar.',
    );
    const retry = screen.getByRole('button', { name: 'Torna-ho a provar' });
    expect(retry.props.accessibilityHint).toBe('Torna a carregar els esdeveniments');
    await fireEvent.press(retry);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('shows no retry button for an error that will not go away', async () => {
    await render(<MapStatus state="error" code="SOME_UNKNOWN_CODE" />);

    expect(screen.getByRole('alert')).toHaveTextContent('Alguna cosa ha anat malament.');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('points to the Agenda when none of the events has a place on the map (TG-728)', async () => {
    const onShowAgenda = jest.fn();
    await render(<MapStatus state="noLocation" onShowAgenda={onShowAgenda} />);

    expect(screen.getByText("Cap d'aquests esdeveniments té una ubicació al mapa.")).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Veure la llista' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: "Veure l'Agenda" }));
    expect(onShowAgenda).toHaveBeenCalledTimes(1);
  });
});
