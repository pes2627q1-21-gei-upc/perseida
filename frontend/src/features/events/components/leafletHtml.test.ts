import { colors } from '../../../shared/theme';
import { buildLeafletHtml } from './leafletHtml';
import { MARKER_SIZE, markerCss, markerIconHtml, markerPalette } from './markerIcon';
import {
  BASE_MAP_ATTRIBUTION,
  BASE_MAP_TILES,
  MAP_ATTRIBUTION_PREFIX,
  type MapMarker,
  WORLD_BOUNDS,
} from '../../../shared/map/mapTiles';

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
const STYLE = { palette: markerPalette(colors.nit), reduceMotion: false };
const ZOOM = { zoomIn: 'Apropa', zoomOut: 'Allunya' };

describe('buildLeafletHtml', () => {
  it('fits the markers when it has no camera to keep', () => {
    const html = buildLeafletHtml(MARKERS, 'Mapa', STYLE, ZOOM);

    expect(html).toContain('map.fitBounds(points, {"padding":[40,40],"maxZoom":6});');
  });

  it('opens at the camera of the user, without fitting the markers, when it has one', () => {
    const html = buildLeafletHtml(MARKERS, 'Mapa', STYLE, ZOOM, {
      latitude: 41.39,
      longitude: 2.17,
      zoom: 9,
    });

    expect(html).toContain('.setView([41.39,2.17], 9)');
    expect(html).not.toContain('map.fitBounds(');
  });

  it('reports every camera move to the app, so a reload can keep it', () => {
    const html = buildLeafletHtml(MARKERS, 'Mapa', STYLE, ZOOM);

    expect(html).toContain("map.on('moveend'");
    expect(html).toContain('JSON.stringify({ view: {');
  });

  it('loads the pinned Leaflet 1.9.4 with subresource integrity', () => {
    const html = buildLeafletHtml(MARKERS, 'Mapa', STYLE, ZOOM);

    expect(html).toContain('https://unpkg.com/leaflet@1.9.4/dist/leaflet.js');
    expect(html).toContain('sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=');
    expect(html).toContain('https://unpkg.com/leaflet@1.9.4/dist/leaflet.css');
    expect(html).toContain('sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=');
    expect(html).toContain('crossorigin=""');
  });

  it('uses the base map tiles with their attribution', () => {
    const html = buildLeafletHtml(MARKERS, 'Mapa', STYLE, ZOOM);

    expect(html).toContain(JSON.stringify(BASE_MAP_TILES));
    expect(html).toContain(JSON.stringify(BASE_MAP_ATTRIBUTION));
    expect(html).toContain(
      `map.attributionControl.setPrefix(${JSON.stringify(MAP_ATTRIBUTION_PREFIX)});`,
    );
  });

  it('embeds every marker with its position and accessible label', () => {
    const html = buildLeafletHtml(MARKERS, 'Mapa', STYLE, ZOOM);

    for (const marker of MARKERS) {
      expect(html).toContain(`"id":"${marker.id}"`);
      expect(html).toContain(`"latitude":${marker.latitude}`);
      expect(html).toContain(`"longitude":${marker.longitude}`);
      expect(html).toContain(`"label":"${marker.label}"`);
    }
  });

  it('draws each marker as a glass orb of its category, not the default Leaflet pin', () => {
    const html = buildLeafletHtml(MARKERS, 'Mapa', STYLE, ZOOM);

    expect(html).toContain('L.divIcon(');
    expect(html).toContain(`iconSize: [${MARKER_SIZE}, ${MARKER_SIZE}]`);
    for (const marker of MARKERS) {
      expect(html).toContain(JSON.stringify(markerIconHtml(marker)).replace(/</g, '\\u003c'));
    }
    expect(html).toContain(markerCss(STYLE.palette, { reduceMotion: false }));
  });

  it('freezes the halo when the app asks for reduced motion', () => {
    const html = buildLeafletHtml(MARKERS, 'Mapa', { ...STYLE, reduceMotion: true }, ZOOM);

    expect(html).toContain(markerCss(STYLE.palette, { reduceMotion: true }));
    expect(html).not.toContain('pm-pulse');
  });

  it('puts the zoom buttons at the bottom right, away from the notch and the top bar', () => {
    const html = buildLeafletHtml(MARKERS, 'Mapa', STYLE, ZOOM);

    expect(html).toContain('zoomControl: false');
    expect(html).toContain("L.control.zoom({ position: 'bottomright', zoomInTitle: ");
  });

  it('names the zoom buttons in the language of the app, not in English', () => {
    const html = buildLeafletHtml(MARKERS, 'Mapa', STYLE, ZOOM);

    expect(html).toContain('zoomInTitle: "Apropa"');
    expect(html).toContain('zoomOutTitle: "Allunya"');
  });

  it('cannot be broken out of by the zoom titles', () => {
    const html = buildLeafletHtml(MARKERS, 'Mapa', STYLE, {
      zoomIn: '</script><script>alert(1)</script>',
      zoomOut: 'x',
    });

    expect(html).not.toContain('</script><script>alert(1)');
  });

  it('paints the page behind the tiles with the map background of the theme', () => {
    const html = buildLeafletHtml(MARKERS, 'Mapa', STYLE, ZOOM);

    expect(html).toContain(`background: ${colors.nit.map.background};`);
  });

  it('labels the map region for screen readers', () => {
    expect(buildLeafletHtml(MARKERS, "Mapa d'esdeveniments", STYLE, ZOOM)).toContain(
      'aria-label="Mapa d&#39;esdeveniments"',
    );
  });

  it('cannot be broken out of by text coming from the API', () => {
    const hostile: MapMarker[] = [
      {
        id: 'x',
        latitude: 0,
        longitude: 0,
        label: '</script><script>alert(1)</script>',
        kind: 'event',
        category: 'launch',
        active: false,
      },
    ];

    const html = buildLeafletHtml(hostile, '"><img src=x onerror=alert(1)>', STYLE, ZOOM);

    expect(html).not.toContain('</script><script>alert(1)');
    expect(html).not.toContain('<img src=x');
  });

  // Regression (TG-966): the map opened with black bands above and below a thin strip of world.
  it('never pans past the top or the bottom of the world', () => {
    const html = buildLeafletHtml(MARKERS, 'Mapa', STYLE, ZOOM);

    expect(html).toContain(`maxBounds: ${JSON.stringify(WORLD_BOUNDS)}, maxBoundsViscosity: 1`);
  });

  it('never zooms out past filling the map with the world, also after a resize', () => {
    const html = buildLeafletHtml(MARKERS, 'Mapa', STYLE, ZOOM);

    expect(html).toContain(
      `function fillWithWorld() { map.setMinZoom(0); map.setMinZoom(map.getBoundsZoom(${JSON.stringify(WORLD_BOUNDS)}, true)); }`,
    );
    expect(html).toContain('fillWithWorld();');
    expect(html).toContain("map.on('resize', fillWithWorld);");
  });
});
