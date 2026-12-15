import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import {
  launchDetails,
  lunarDetails,
  lunarEclipseDetails,
  meteorShowerDetails,
  solarGlobalDetails,
} from '../../../../../__mocks__/eventDetails';
import { launchEvent, lunarEvent } from '../../../../../__mocks__/events';
import { AppError } from '../../../../shared/errors';
import i18n from '../../../../shared/i18n';
import { detailsStatus, EventDetailsScreen } from './EventDetailsScreen';

const mockRouter = { back: jest.fn(), canGoBack: jest.fn(() => true), replace: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

const mockQuery = {
  data: undefined as unknown,
  error: null as AppError | null,
  isError: false,
  refetch: jest.fn(),
};
const mockUseEventDetails = jest.fn<typeof mockQuery, unknown[]>(() => mockQuery);
jest.mock('../../hooks/useEventDetails', () => ({
  useEventDetails: (...args: unknown[]) => mockUseEventDetails(...args),
}));

let mockEvents: { all: unknown[] } | undefined;
jest.mock('../../hooks/useEvents', () => ({
  useMapEvents: () => ({ data: mockEvents }),
}));

jest.mock('./SolarLocalPanel', () => ({
  SolarLocalPanel: ({ eventId }: { eventId: string }) => {
    const { Text: Label } = jest.requireActual('react-native');
    return <Label>{`panel-local-${eventId}`}</Label>;
  },
}));

const mockFocus = jest.fn();
jest.mock('../../details/useFocusOnWeb', () => ({
  useFocusOnWeb: (...args: unknown[]) => mockFocus(...args),
}));

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const HIDDEN = { includeHiddenElements: true };
const t = (key: string) => i18n.t(key);

function show(partial: Partial<typeof mockQuery>) {
  Object.assign(mockQuery, { data: undefined, error: null, isError: false }, partial);
}

async function open(eventId = launchDetails.event_id) {
  await render(
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <EventDetailsScreen eventId={eventId} />
    </SafeAreaProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockEvents = {
    all: [
      { ...launchEvent, status: 'upcoming' },
      { ...lunarEvent, status: 'active' },
    ],
  };
  show({});
});

describe('detailsStatus', () => {
  it('has no page without an id: it is a sheet that does not exist, and nothing is asked', () => {
    expect(detailsStatus({ hasId: false, hasData: false, isError: false })).toBe('missing');
    expect(detailsStatus({ hasId: false, hasData: true, isError: false })).toBe('missing');
  });

  it('waits for the data, and shows it as soon as it has it', () => {
    expect(detailsStatus({ hasId: true, hasData: false, isError: false })).toBe('loading');
    expect(detailsStatus({ hasId: true, hasData: true, isError: false })).toBe('ready');
  });

  it('only fails when it has nothing to show: a refresh that fails keeps the sheet', () => {
    expect(detailsStatus({ hasId: true, hasData: false, isError: true })).toBe('error');
    expect(detailsStatus({ hasId: true, hasData: true, isError: true })).toBe('ready');
  });
});

describe('EventDetailsScreen states', () => {
  it('while it loads, keeps the way back and says it is loading', async () => {
    await open();

    expect(screen.getByLabelText(t('events.details.loading'))).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: t('common.back') })).toBeOnTheScreen();
    expect(mockFocus).toHaveBeenLastCalledWith(expect.anything(), false);
  });

  it('goes back from the bar', async () => {
    await open();

    await fireEvent.press(screen.getByRole('button', { name: t('common.back') }));

    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('asks for the sheet of the event of the route', async () => {
    await open('abc');

    expect(mockUseEventDetails).toHaveBeenCalledWith('abc');
  });

  it('offers to try again when the error is transient', async () => {
    show({
      isError: true,
      error: new AppError({ kind: 'network', code: 'NETWORK_ERROR', retryable: true }),
    });
    await open();

    expect(screen.getByText(t('errors.NETWORK_ERROR'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: t('events.details.retry') }));

    expect(mockQuery.refetch).toHaveBeenCalledTimes(1);
  });

  it('says the event does not exist, with no retry that could not help', async () => {
    show({
      isError: true,
      error: new AppError({ kind: 'http', code: 'EVENT_NOT_FOUND', status: 404, retryable: false }),
    });
    await open();

    expect(screen.getByText(t('errors.EVENT_NOT_FOUND'))).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: t('events.details.retry') })).toBeNull();
    expect(screen.getByRole('button', { name: t('common.back') })).toBeOnTheScreen();
  });

  it('treats an empty id as an event that does not exist, without asking the API', async () => {
    await open('');

    expect(mockUseEventDetails).toHaveBeenCalledWith(undefined);
    expect(screen.getByText(t('errors.EVENT_NOT_FOUND'))).toBeOnTheScreen();
  });

  it('keeps the sheet when a refresh fails after it had loaded', async () => {
    show({
      data: launchDetails,
      isError: true,
      error: new AppError({ kind: 'network', code: 'NETWORK_ERROR', retryable: true }),
    });
    await open();

    expect(screen.queryByText(t('errors.NETWORK_ERROR'))).toBeNull();
    expect(screen.getByLabelText(/^Coet: Falcon 9 Block 5/)).toBeOnTheScreen();
  });
});

describe('EventDetailsScreen sheet', () => {
  it('has the event as the heading of the page, with its category', async () => {
    show({ data: launchDetails });
    await open();

    expect(screen.getByRole('header', { name: launchEvent.title })).toBeOnTheScreen();
    expect(screen.getByText(t('events.category.launch'))).toBeOnTheScreen();
    expect(mockFocus).toHaveBeenLastCalledWith(expect.anything(), true);
  });

  it('says what the page is under the bar', async () => {
    show({ data: launchDetails });
    await open();

    expect(t('events.details.title')).toBe("Detalls de l'esdeveniment");
    expect(screen.getByText(t('events.details.subtitle'))).toBeOnTheScreen();
  });

  it('still has a page when the event is not among the ones of the app', async () => {
    mockEvents = undefined;
    show({ data: launchDetails });
    await open();

    // The bar and the head of the page both say it.
    expect(screen.getAllByRole('header', { name: t('events.details.title') })).toHaveLength(2);
    expect(screen.getByText(t('events.category.launch'))).toBeOnTheScreen();
  });

  it('gives the technical data its heading and the explanation only the one of its card', async () => {
    show({ data: launchDetails });
    await open();

    expect(screen.getByRole('header', { name: t('events.details.sectionData') })).toBeOnTheScreen();
    // The card of the explanation brings its own heading: there is no second one before it.
    expect(screen.queryByRole('header', { name: 'Per què passa' })).toBeNull();
    expect(screen.getByRole('header', { name: launchDetails.explanation.title })).toBeOnTheScreen();
    expect(screen.getByText(launchDetails.explanation.body)).toBeOnTheScreen();
  });

  it('shows the cards of a launch', async () => {
    show({ data: launchDetails });
    await open();

    expect(screen.getByLabelText('Coet: Falcon 9 Block 5, Falcon')).toBeOnTheScreen();
    expect(screen.getByLabelText('Proveïdor: SpaceX')).toBeOnTheScreen();
    expect(screen.queryByText('panel-local-' + launchDetails.event_id)).toBeNull();
  });

  it('shows the Moon with its phase disc inside the illumination card', async () => {
    show({ data: lunarDetails });
    mockEvents = { all: [{ ...lunarEvent, status: 'active' }] };
    await open(lunarDetails.event_id);

    expect(screen.getByLabelText(/^Il·luminació: 100/)).toBeOnTheScreen();
    expect(screen.getByTestId('phase-disc', HIDDEN)).toBeOnTheScreen();
    expect(screen.getByLabelText('Apsi: A prop del perigeu')).toBeOnTheScreen();
  });

  it.each([
    [true, 'events.details.phase.waxing'],
    [false, 'events.details.phase.waning'],
  ])('announces the %s Moon phase in the illumination card', async (waxing, phaseKey) => {
    show({
      data: {
        ...lunarDetails,
        technical_data: { ...lunarDetails.technical_data, waxing },
      },
    });
    await open(lunarDetails.event_id);

    const illuminationCard = screen.getByLabelText(/^Il·luminació:/);
    expect(illuminationCard.props.accessibilityLabel).toContain(t(phaseKey));
  });

  it('shows the eclipse cards of the Moon only when there is an eclipse', async () => {
    show({ data: lunarEclipseDetails });
    await open();

    expect(screen.getByLabelText("Tipus d'eclipsi: Total")).toBeOnTheScreen();
    expect(screen.getByLabelText(/^Magnitud umbral: 1,200/)).toBeOnTheScreen();
  });

  it('has no phase disc without an illumination', async () => {
    show({
      data: {
        ...lunarDetails,
        technical_data: { ...lunarDetails.technical_data, illumination_pct: null },
      },
    });
    await open();

    expect(screen.queryByTestId('phase-disc', HIDDEN)).toBeNull();
  });

  it('shows the cards of a meteor shower', async () => {
    show({ data: meteorShowerDetails });
    await open();

    expect(screen.getByLabelText(/^Taxa zenital \(ZHR\): 15 meteors per hora/)).toBeOnTheScreen();
  });

  it('shows the global data of a solar eclipse, and the panel of what is seen from the place', async () => {
    show({ data: solarGlobalDetails });
    await open(solarGlobalDetails.event_id);

    expect(screen.getByLabelText("Tipus d'eclipsi: Parcial")).toBeOnTheScreen();
    expect(screen.getByText('panel-local-' + solarGlobalDetails.event_id)).toBeOnTheScreen();
  });

  it('asks for the place even when the type of the eclipse is not known', async () => {
    show({
      data: { ...solarGlobalDetails, technical_data: { eclipse_type: null, local: null } },
    });
    await open(solarGlobalDetails.event_id);

    expect(screen.getByText('panel-local-' + solarGlobalDetails.event_id)).toBeOnTheScreen();
    expect(screen.queryByRole('header', { name: t('events.details.sectionData') })).toBeNull();
  });

  it('with no technical data at all, keeps only the head and the explanation', async () => {
    show({
      data: {
        ...launchDetails,
        technical_data: {
          rocket_name: null,
          rocket_family: null,
          provider: null,
          status: null,
          mission_type: null,
          orbit: null,
          pad_name: null,
        },
      },
    });
    await open();

    expect(screen.queryByRole('header', { name: t('events.details.sectionData') })).toBeNull();
    expect(screen.getByRole('header', { name: launchEvent.title })).toBeOnTheScreen();
    expect(screen.getByText(launchDetails.explanation.body)).toBeOnTheScreen();
  });

  it('enters its sections one after another', async () => {
    show({ data: launchDetails });
    await open();

    expect(screen.getAllByTestId('reveal').length).toBe(2);
  });
});
