import 'leaflet/dist/leaflet.css';

import { divIcon } from 'leaflet';
import { useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AttributionControl,
  MapContainer,
  Marker,
  TileLayer,
  useMap,
  ZoomControl,
} from 'react-leaflet';

import { useTheme } from '../../../shared/theme';
import { useCalmMotion } from '../../../shared/ui/useCalmMotion';
import { MARKER_SIZE, markerCss, markerIconHtml, markerPalette } from './markerIcon';
import {
  BASE_MAP_ATTRIBUTION,
  BASE_MAP_MAX_ZOOM,
  BASE_MAP_TILES,
  type EventMapProps,
  FIT_BOUNDS_OPTIONS,
  MAP_ATTRIBUTION_PREFIX,
  type MapMarker,
  WORLD_BOUNDS,
  WORLD_CENTER,
  WORLD_ZOOM,
} from '../../../shared/map/mapTiles';

/**
 * Brings the first markers into view; with none, the world stays in view. Later markers (a new
 * filter) keep the zoom and position the user left.
 */
function FitToMarkers({ markers }: { markers: MapMarker[] }) {
  const map = useMap();
  const fitted = useRef(false);
  useEffect(() => {
    if (fitted.current || markers.length === 0) return;
    fitted.current = true;
    map.fitBounds(
      markers.map((m) => [m.latitude, m.longitude] as [number, number]),
      FIT_BOUNDS_OPTIONS,
    );
  }, [map, markers]);
  return null;
}

/**
 * Leaflet only measures its container on load and on window resize: when the container changes
 * size by itself (the side panel opens beside the map) it has to be told to measure it again.
 */
function InvalidateOnResize() {
  const map = useMap();
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);
  return null;
}

/**
 * Keeps the world filling the map (TG-966): the lowest zoom is the one where the world fills its
 * height, worked out again whenever the map changes size. It goes back to 0 first, since
 * getBoundsZoom never answers below the current minimum.
 */
function FillWithWorld() {
  const map = useMap();
  useEffect(() => {
    const fill = () => {
      map.setMinZoom(0);
      map.setMinZoom(map.getBoundsZoom(WORLD_BOUNDS, true));
    };
    fill();
    map.on('resize', fill);
    return () => {
      map.off('resize', fill);
    };
  }, [map]);
  return null;
}

/**
 * Puts the CSS of the orbs in the page while the map is shown. It goes in as `textContent`,
 * which can never become markup; it is built from our constants and theme tokens only.
 */
function useOrbStyles(css: string) {
  useEffect(() => {
    const style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);
    return () => style.remove();
  }, [css]);
}

function orbIcon(marker: MapMarker) {
  return divIcon({
    className: 'pm-marker',
    html: markerIconHtml(marker),
    iconSize: [MARKER_SIZE, MARKER_SIZE],
    iconAnchor: [MARKER_SIZE / 2, MARKER_SIZE / 2],
  });
}

/**
 * Web events map (TG-52, ADR-0032): Leaflet through react-leaflet, bundled with the app, so it
 * works with the current CSP (`script-src 'self'`; tiles are images, `img-src https:`).
 * Markers are the glass orbs of their category (the same HTML as the mobile map): focusable,
 * opened with Enter, and named after the event through their title.
 */
export function EventMap({ markers, label, onSelect }: EventMapProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const reduceMotion = useCalmMotion();
  const palette = useMemo(() => markerPalette(colors), [colors]);
  const css = useMemo(() => markerCss(palette, { reduceMotion }), [palette, reduceMotion]);
  useOrbStyles(css);
  const icons = useMemo(() => new Map(markers.map((m) => [m.id, orbIcon(m)])), [markers]);

  return (
    <div role="region" aria-label={label} style={{ flex: 1, height: '100%', width: '100%' }}>
      <MapContainer
        center={WORLD_CENTER}
        zoom={WORLD_ZOOM}
        worldCopyJump
        maxBounds={WORLD_BOUNDS}
        maxBoundsViscosity={1}
        zoomControl={false}
        attributionControl={false}
        style={{ height: '100%', width: '100%', background: palette.background }}
      >
        <TileLayer
          url={BASE_MAP_TILES}
          attribution={BASE_MAP_ATTRIBUTION}
          maxZoom={BASE_MAP_MAX_ZOOM}
        />
        {markers.map((m) => (
          <Marker
            key={m.id}
            position={[m.latitude, m.longitude]}
            icon={icons.get(m.id)}
            title={m.label}
            keyboard
            eventHandlers={{ click: () => onSelect(m.id) }}
          />
        ))}
        {/* The top of the map is under the floating bar of the screen. */}
        <AttributionControl position="bottomright" prefix={MAP_ATTRIBUTION_PREFIX} />
        <ZoomControl
          position="bottomright"
          zoomInTitle={t('events.map.zoomIn')}
          zoomOutTitle={t('events.map.zoomOut')}
        />
        {/* Before FitToMarkers: fitBounds animates, and while it does Leaflet does not bring the
            zoom up to a minimum set later, so the map would end below it (TG-966). */}
        <FillWithWorld />
        <FitToMarkers markers={markers} />
        <InvalidateOnResize />
      </MapContainer>
    </div>
  );
}
