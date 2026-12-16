import { fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, Linking, Platform } from 'react-native';

import { solarDetails, solarGlobalDetails } from '../../../../../__mocks__/eventDetails';
import { AppError } from '../../../../shared/errors';
import i18n from '../../../../shared/i18n';
import type { LocationStatus } from '../../../../shared/location/useDeviceLocation';
import { panelView, SolarLocalPanel } from './SolarLocalPanel';

const mockRequest = jest.fn();
const mockLocation = {
  status: 'idle' as LocationStatus,
  position: null as { latitude: number; longitude: number } | null,
  request: mockRequest,
};
jest.mock('../../../../shared/location/useDeviceLocation', () => ({
  useDeviceLocation: () => mockLocation,
}));

const mockRefetch = jest.fn();
const mockQuery = {
  data: undefined as unknown,
  error: null as AppError | null,
  isPending: false,
  isError: false,
  refetch: mockRefetch,
};
const mockUseEventDetails = jest.fn<typeof mockQuery, unknown[]>(() => mockQuery);
jest.mock('../../hooks/useEventDetails', () => ({
  useEventDetails: (...args: unknown[]) => mockUseEventDetails(...args),
}));

const t = (key: string) => i18n.t(key);
const POSITION = { latitude: 41.4036, longitude: 2.1744 };
const EVENT_ID = solarDetails.event_id;

function locate(status: LocationStatus) {
  mockLocation.status = status;
  mockLocation.position = status === 'granted' ? POSITION : null;
}

function query(partial: Partial<typeof mockQuery>) {
  Object.assign(
    mockQuery,
    { data: undefined, error: null, isPending: false, isError: false },
    partial,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.restoreAllMocks();
  locate('idle');
  query({ isPending: true });
});

describe('panelView', () => {
  const base = { askedAgain: false, local: 'pending' as const };

  it('asks the position first: idle and locating are the same wait', () => {
    expect(panelView({ ...base, status: 'idle' })).toBe('needsLocation');
    expect(panelView({ ...base, status: 'locating' })).toBe('locating');
  });

  it('tells why the position is needed, and points to the settings once asking again failed', () => {
    expect(panelView({ ...base, status: 'denied' })).toBe('denied');
    expect(panelView({ ...base, status: 'denied', askedAgain: true })).toBe('deniedAgain');
  });

  it('offers to try again when the position cannot be read', () => {
    expect(panelView({ ...base, status: 'unavailable' })).toBe('unavailable');
  });

  it('follows the request of the local data once it has the position', () => {
    expect(panelView({ ...base, status: 'granted' })).toBe('loading');
    expect(panelView({ ...base, status: 'granted', local: 'error' })).toBe('error');
    expect(panelView({ ...base, status: 'granted', local: 'empty' })).toBe('notVisible');
    expect(panelView({ ...base, status: 'granted', local: 'data' })).toBe('data');
  });
});

describe('SolarLocalPanel', () => {
  it('waits for the explicit “Use my location” action before asking', async () => {
    await render(<SolarLocalPanel eventId={EVENT_ID} />);

    expect(mockRequest).not.toHaveBeenCalled();
    await fireEvent.press(
      screen.getByRole('button', { name: t('events.details.local.useLocation') }),
    );
    expect(mockRequest).toHaveBeenCalledTimes(1);
  });

  it('does not ask again while it is locating', async () => {
    locate('locating');

    await render(<SolarLocalPanel eventId={EVENT_ID} />);

    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('shows a spinner with its label while it locates', async () => {
    locate('locating');

    await render(<SolarLocalPanel eventId={EVENT_ID} />);

    expect(screen.getByLabelText(t('events.details.local.locating'))).toBeOnTheScreen();
  });

  it('does not ask for the local data until it has the position', async () => {
    await render(<SolarLocalPanel eventId={EVENT_ID} />);

    expect(mockUseEventDetails).toHaveBeenLastCalledWith(undefined, null);
  });

  it('explains why it needs the location, read out as it appears', async () => {
    locate('denied');

    await render(<SolarLocalPanel eventId={EVENT_ID} />);

    const message = screen.getByText(t('events.details.local.denied'));
    expect(message.props.accessibilityLiveRegion).toBe('polite');
    expect(screen.getByRole('header', { name: t('events.details.local.title') })).toBeOnTheScreen();
  });

  it('announces the message on iOS, where the live region is not read by itself', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    locate('denied');

    await render(<SolarLocalPanel eventId={EVENT_ID} />);

    expect(announce).toHaveBeenCalledWith(t('events.details.local.denied'));
  });

  it('asks again when the person asks for it', async () => {
    locate('denied');
    await render(<SolarLocalPanel eventId={EVENT_ID} />);
    mockRequest.mockClear();

    await fireEvent.press(screen.getByRole('button', { name: t('events.details.local.ask') }));

    expect(mockRequest).toHaveBeenCalledTimes(1);
  });

  it('offers the settings when it is still denied after asking again', async () => {
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue();
    locate('denied');
    await render(<SolarLocalPanel eventId={EVENT_ID} />);
    await fireEvent.press(screen.getByRole('button', { name: t('events.details.local.ask') }));

    expect(screen.queryByRole('button', { name: t('events.details.local.ask') })).toBeNull();
    await fireEvent.press(
      screen.getByRole('button', { name: t('events.details.local.openSettings') }),
    );

    expect(openSettings).toHaveBeenCalledTimes(1);
  });

  it('TG-55 explains browser permission settings without calling native settings', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue();
    locate('denied');
    await render(<SolarLocalPanel eventId={EVENT_ID} />);
    await fireEvent.press(screen.getByRole('button', { name: t('events.details.local.ask') }));

    expect(screen.getByText(t('events.details.local.browserSettingsHint'))).toBeOnTheScreen();
    expect(
      screen.queryByRole('button', { name: t('events.details.local.openSettings') }),
    ).toBeNull();
    expect(openSettings).not.toHaveBeenCalled();
  });
  it('does not break when the device cannot open its settings', async () => {
    jest.spyOn(Linking, 'openSettings').mockRejectedValue(new Error('no settings'));
    locate('denied');
    await render(<SolarLocalPanel eventId={EVENT_ID} />);
    await fireEvent.press(screen.getByRole('button', { name: t('events.details.local.ask') }));

    await expect(
      fireEvent.press(screen.getByRole('button', { name: t('events.details.local.openSettings') })),
    ).resolves.not.toThrow();
  });

  it('offers to try again when the position is not available', async () => {
    locate('unavailable');
    await render(<SolarLocalPanel eventId={EVENT_ID} />);
    mockRequest.mockClear();

    expect(screen.getByText(t('events.details.local.unavailable'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: t('events.details.retry') }));

    expect(mockRequest).toHaveBeenCalledTimes(1);
  });

  it('asks for the local data with the position, and waits for it', async () => {
    locate('granted');

    await render(<SolarLocalPanel eventId={EVENT_ID} />);

    expect(mockUseEventDetails).toHaveBeenLastCalledWith(EVENT_ID, POSITION);
    expect(screen.getByLabelText(t('events.details.local.loading'))).toBeOnTheScreen();
  });

  it('shows the readings from the place, each card as one element', async () => {
    locate('granted');
    query({ data: solarDetails });

    await render(<SolarLocalPanel eventId={EVENT_ID} />);

    expect(screen.getByRole('header', { name: t('events.details.local.title') })).toBeOnTheScreen();
    expect(screen.getByLabelText(/^Obscuració: 100 %/)).toBeOnTheScreen();
    expect(screen.getByLabelText(/^Magnitud: 1,030/)).toBeOnTheScreen();
    expect(screen.getByLabelText(/^Màxim: /)).toBeOnTheScreen();
    expect(
      screen.getByLabelText(/^Durada de l'eclipsi visible: 1 h 19 min 49 s/),
    ).toBeOnTheScreen();
  });

  it('says there is no eclipse from here when the place has no data', async () => {
    locate('granted');
    query({ data: solarGlobalDetails });

    await render(<SolarLocalPanel eventId={EVENT_ID} />);

    expect(screen.getByText(t('events.details.local.notVisible'))).toBeOnTheScreen();
  });

  it('offers to try again when the local data failed to load and it is worth trying', async () => {
    locate('granted');
    query({
      isError: true,
      error: new AppError({ kind: 'network', code: 'NETWORK_ERROR', retryable: true }),
    });
    await render(<SolarLocalPanel eventId={EVENT_ID} />);

    expect(screen.getByText(t('errors.NETWORK_ERROR'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: t('events.details.retry') }));

    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });

  it('only says what failed when trying again would not help', async () => {
    locate('granted');
    query({
      isError: true,
      error: new AppError({ kind: 'http', code: 'EVENT_NOT_FOUND', status: 404, retryable: false }),
    });

    await render(<SolarLocalPanel eventId={EVENT_ID} />);

    expect(screen.getByText(t('errors.EVENT_NOT_FOUND'))).toBeOnTheScreen();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
