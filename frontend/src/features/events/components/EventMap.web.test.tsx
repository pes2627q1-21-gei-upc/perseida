import { render, screen } from '@testing-library/react-native';

import { colors } from '../../../shared/theme';
import { EventMap } from './EventMap.web';
import { MARKER_SIZE, markerCss, markerIconHtml, markerPalette } from './markerIcon';
import {
  BASE_MAP_ATTRIBUTION,
  BASE_MAP_TILES,
  MAP_ATTRIBUTION_PREFIX,
  type MapMarker,
  WORLD_BOUNDS,
} from '../../../shared/map/mapTiles';

const mockFitBounds = jest.fn();
const mockInvalidateSize = jest.fn();
const mockSetMinZoom = jest.fn();
const mockGetBoundsZoom = jest.fn(() => 3);
const mockOn = jest.fn();
const mockOff = jest.fn();

// ResizeObserver does not exist in Jest: a fake one that lets the test notify a size change.
let mockObservers: MockResizeObserver[] = [];
class MockResizeObserver {
  observe = jest.fn();
  unobserve = jest.fn();
  disconnect = jest.fn();
  constructor(public callback: () => void) {
    mockObservers.push(this);
  }
}

// Leaflet needs a real DOM, which Jest's React Native environment does not have: each
// react-leaflet component becomes a View that keeps its props for the assertions.
jest.mock('react-leaflet', () => {
  const { View: MockView } = jest.requireActual('react-native');
  return {
    MapContainer: (props: object) => <MockView testID="map" {...props} />,
    TileLayer: (props: object) => <MockView testID="tiles" {...props} />,
    Marker: (props: object) => <MockView testID="marker" {...props} />,
    ZoomControl: (props: object) => <MockView testID="zoom" {...props} />,
    AttributionControl: (props: object) => <MockView testID="attribution" {...props} />,
    useMap: () => ({
      fitBounds: mockFitBounds,
      invalidateSize: mockInvalidateSize,
      setMinZoom: mockSetMinZoom,
      getBoundsZoom: mockGetBoundsZoom,
      on: mockOn,
      off: mockOff,
      getContainer: () => ({ id: 'leaflet-container' }),
    }),
  };
});
// divIcon only builds the options object, so the mock hands them back as they are.
jest.mock('leaflet', () => ({ divIcon: (options: object) => ({ divIcon: options }) }));
jest.mock('leaflet/dist/leaflet.css', () => ({}), { virtual: true });

const MARKERS: MapMarker[] = [
  {
    id: 'e1',
    latitude: 28.5618,
    longitude: -80.577,
    label: 'Falcon 9 launch',
    kind: 'event',
    category: 'launch',
    active: true,
  },
  {
    id: 'e2',
    latitude: 41.39,
    longitude: 2.17,
    label: 'Barcelona event',
    kind: 'event',
    category: 'lunar',
    active: false,
  },
];
const LABEL = "Mapa d'esdeveniments";

// Jest's React Native environment has no DOM: a minimal document receives the <style>.
const mockHead = { appendChild: jest.fn() };
const realDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
beforeAll(() => {
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      head: mockHead,
      createElement: () => ({ textContent: '', remove: jest.fn() }),
    },
  });
});

afterAll(() => {
  if (realDocument) Object.defineProperty(globalThis, 'document', realDocument);
  else Reflect.deleteProperty(globalThis, 'document');
});

beforeEach(() => {
  mockObservers = [];
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = MockResizeObserver;
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, 'ResizeObserver');
  mockInvalidateSize.mockClear();
  mockFitBounds.mockClear();
  mockSetMinZoom.mockClear();
  mockGetBoundsZoom.mockClear();
  mockOn.mockClear();
  mockOff.mockClear();
  mockHead.appendChild.mockClear();
});

describe('EventMap (web)', () => {
  it('draws the base map tiles with their attribution', async () => {
    await render(<EventMap markers={MARKERS} label={LABEL} onSelect={jest.fn()} />);

    const tiles = screen.getByTestId('tiles');
    expect(tiles.props.url).toBe(BASE_MAP_TILES);
    expect(tiles.props.attribution).toBe(BASE_MAP_ATTRIBUTION);
  });

  it('credits Leaflet with a link in a new tab instead of the default prefix', async () => {
    await render(<EventMap markers={MARKERS} label={LABEL} onSelect={jest.fn()} />);

    expect(screen.getByTestId('map').props.attributionControl).toBe(false);
    expect(screen.getByTestId('attribution').props.prefix).toBe(MAP_ATTRIBUTION_PREFIX);
  });

  it('paints the map behind the tiles with the map background of the theme', async () => {
    await render(<EventMap markers={MARKERS} label={LABEL} onSelect={jest.fn()} />);

    expect(screen.getByTestId('map').props.style.background).toBe(colors.dia.map.background);
  });

  it('labels the map region for screen readers', async () => {
    await render(<EventMap markers={MARKERS} label={LABEL} onSelect={jest.fn()} />);

    // MapContainer passes its props to Leaflet, not to the DOM: a wrapping region carries the label.
    expect(screen.root!.props.role).toBe('region');
    expect(screen.root!.props['aria-label']).toBe(LABEL);
  });

  it('places one marker per event, with an accessible label', async () => {
    await render(<EventMap markers={MARKERS} label={LABEL} onSelect={jest.fn()} />);

    const markers = screen.getAllByTestId('marker');
    expect(markers.map((m) => m.props.position)).toEqual([
      [28.5618, -80.577],
      [41.39, 2.17],
    ]);
    expect(markers.map((m) => m.props.title)).toEqual(['Falcon 9 launch', 'Barcelona event']);
    expect(markers.map((m) => m.props.keyboard)).toEqual([true, true]);
  });

  it('draws each marker as the glass orb of its category instead of the default pin', async () => {
    await render(<EventMap markers={MARKERS} label={LABEL} onSelect={jest.fn()} />);

    const icons = screen.getAllByTestId('marker').map((m) => m.props.icon.divIcon);
    expect(icons.map((icon) => icon.html)).toEqual(MARKERS.map((m) => markerIconHtml(m)));
    expect(icons[0].iconSize).toEqual([MARKER_SIZE, MARKER_SIZE]);
    expect(icons[0].className).toBe('pm-marker');
  });

  it('adds the orb styles in the colours of the theme while the map is shown', async () => {
    const { unmount } = await render(
      <EventMap markers={MARKERS} label={LABEL} onSelect={jest.fn()} />,
    );

    const css = markerCss(markerPalette(colors.dia), { reduceMotion: false });
    expect(mockHead.appendChild).toHaveBeenCalledTimes(1);
    const style = mockHead.appendChild.mock.calls[0][0];
    expect(style.textContent).toBe(css);

    await unmount();
    expect(style.remove).toHaveBeenCalled();
  });

  it('fits the map to the markers', async () => {
    await render(<EventMap markers={MARKERS} label={LABEL} onSelect={jest.fn()} />);

    expect(mockFitBounds).toHaveBeenCalledWith(
      [
        [28.5618, -80.577],
        [41.39, 2.17],
      ],
      { padding: [40, 40], maxZoom: 6 },
    );
  });

  it('fits only the first markers: a new filter keeps the zoom and position of the user', async () => {
    const view = await render(<EventMap markers={MARKERS} label={LABEL} onSelect={jest.fn()} />);

    await view.rerender(<EventMap markers={[MARKERS[0]]} label={LABEL} onSelect={jest.fn()} />);

    expect(mockFitBounds).toHaveBeenCalledTimes(1);
  });

  it('fits the first markers that arrive after an empty start', async () => {
    const view = await render(<EventMap markers={[]} label={LABEL} onSelect={jest.fn()} />);

    await view.rerender(<EventMap markers={MARKERS} label={LABEL} onSelect={jest.fn()} />);

    expect(mockFitBounds).toHaveBeenCalledTimes(1);
  });

  it('keeps the whole world in view when there are no markers', async () => {
    await render(<EventMap markers={[]} label={LABEL} onSelect={jest.fn()} />);

    expect(mockFitBounds).not.toHaveBeenCalled();
  });

  it('puts the zoom buttons at the bottom right, away from the top bar', async () => {
    await render(<EventMap markers={MARKERS} label={LABEL} onSelect={jest.fn()} />);

    expect(screen.getByTestId('map').props.zoomControl).toBe(false);
    expect(screen.getByTestId('zoom').props.position).toBe('bottomright');
  });

  it('names the zoom buttons in the language of the app, not in English', async () => {
    await render(<EventMap markers={MARKERS} label={LABEL} onSelect={jest.fn()} />);

    // Jest runs the app in Catalan (jest.setup.js).
    expect(screen.getByTestId('zoom').props.zoomInTitle).toBe('Apropa');
    expect(screen.getByTestId('zoom').props.zoomOutTitle).toBe('Allunya');
  });

  it('recalculates the map size when its container is resized (TG-647)', async () => {
    await render(<EventMap markers={MARKERS} label={LABEL} onSelect={jest.fn()} />);

    expect(mockObservers.length).toBeGreaterThan(0);
    expect(mockInvalidateSize).not.toHaveBeenCalled();

    mockObservers.forEach((observer) => observer.callback());

    expect(mockInvalidateSize).toHaveBeenCalled();
  });

  it('stops observing the container when the map goes away (TG-647)', async () => {
    const { unmount } = await render(
      <EventMap markers={MARKERS} label={LABEL} onSelect={jest.fn()} />,
    );

    await unmount();

    for (const observer of mockObservers) expect(observer.disconnect).toHaveBeenCalled();
  });

  it('reports the marker the user clicks or activates with the keyboard', async () => {
    const onSelect = jest.fn();
    await render(<EventMap markers={MARKERS} label={LABEL} onSelect={onSelect} />);

    screen.getAllByTestId('marker')[1].props.eventHandlers.click();

    expect(onSelect).toHaveBeenCalledWith('e2');
  });

  // Regression (TG-966): the map opened with black bands above and below a thin strip of world.
  it('never pans past the top or the bottom of the world', async () => {
    await render(<EventMap markers={MARKERS} label={LABEL} onSelect={jest.fn()} />);

    expect(screen.getByTestId('map').props.maxBounds).toBe(WORLD_BOUNDS);
    expect(screen.getByTestId('map').props.maxBoundsViscosity).toBe(1);
  });

  it('never zooms out past filling the map with the world', async () => {
    await render(<EventMap markers={MARKERS} label={LABEL} onSelect={jest.fn()} />);

    // The minimum goes back to 0 first: Leaflet's getBoundsZoom never answers below it.
    expect(mockGetBoundsZoom).toHaveBeenCalledWith(WORLD_BOUNDS, true);
    expect(mockSetMinZoom.mock.calls).toEqual([[0], [3]]);
  });

  // Regression (TG-966): fitted first, the zoom was still animating when the minimum was set, so
  // Leaflet did not correct it and the map ended below the minimum, with black bands.
  it('sets the lowest zoom before fitting the markers that are already there', async () => {
    await render(<EventMap markers={MARKERS} label={LABEL} onSelect={jest.fn()} />);

    const lastMinZoom = Math.max(...mockSetMinZoom.mock.invocationCallOrder);
    expect(lastMinZoom).toBeLessThan(mockFitBounds.mock.invocationCallOrder[0]);
  });

  it('fills the map with the world again when the map changes size', async () => {
    await render(<EventMap markers={MARKERS} label={LABEL} onSelect={jest.fn()} />);
    const [event, fill] = mockOn.mock.calls.find(([name]) => name === 'resize')!;
    mockSetMinZoom.mockClear();
    mockGetBoundsZoom.mockReturnValueOnce(2);

    fill();

    expect(event).toBe('resize');
    expect(mockSetMinZoom.mock.calls).toEqual([[0], [2]]);
  });

  it('stops following the size of the map when it goes away', async () => {
    const { unmount } = await render(
      <EventMap markers={MARKERS} label={LABEL} onSelect={jest.fn()} />,
    );
    const [, fill] = mockOn.mock.calls.find(([name]) => name === 'resize')!;

    await unmount();

    expect(mockOff).toHaveBeenCalledWith('resize', fill);
  });
});
