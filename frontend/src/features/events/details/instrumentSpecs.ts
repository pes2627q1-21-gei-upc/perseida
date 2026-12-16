import type { TFunction } from 'i18next';

import type { EventDetails, SolarDetails } from '../api/getEventDetails';
import { eclipseIcon, type EclipseIconName, type EclipseIconWeight } from './eclipseIcon';
import {
  DASH,
  formatDate,
  formatDateTime,
  formatDeclination,
  formatDecimal,
  formatDuration,
  formatInteger,
  formatPercent,
  formatPeriod,
  orDash,
} from './formatters';

/** Phosphor icon of a card (the screen maps the name to the component). */
export type InstrumentIconName =
  | EclipseIconName
  | 'Info'
  | 'Rocket'
  | 'Buildings'
  | 'Flag'
  | 'Globe'
  | 'MapPinLine'
  | 'Ruler'
  | 'Crosshair'
  | 'Gauge'
  | 'CircleHalfTilt'
  | 'CircleDashed'
  | 'ShootingStar'
  | 'Calendar'
  | 'CalendarBlank'
  | 'Lightning'
  | 'Stack'
  | 'Percent'
  | 'Clock'
  | 'Timer';

/** What one card of the sheet shows. */
export interface InstrumentSpec {
  /** Name of the field (also the key of its label): unique in a sheet. */
  key: string;
  label: string;
  /** The value already formatted, or an em dash when the source gives none. */
  valueText: string;
  /** Short unit to write after the value; `null` when it has none. */
  unitText: string | null;
  /** Second line under the value; `null` when it has none. */
  caption: string | null;
  /** The whole card for a screen reader: «label: value unit». */
  a11yLabel: string;
  iconKey: InstrumentIconName;
  /** Only the eclipse type, whose icons are told apart by weight. */
  iconWeight?: EclipseIconWeight;
  /** The main card of its set: shown larger. */
  featured: boolean;
}

interface Extra {
  unit?: 'km' | 'arcmin' | 'kmPerS' | 'zhr';
  caption?: string;
  captionSpoken?: string;
  iconWeight?: EclipseIconWeight;
  featured?: boolean;
}

const raw = (text: string) => text;

function card(
  t: TFunction,
  key: string,
  iconKey: InstrumentIconName,
  valueText: string,
  { unit, caption, captionSpoken, iconWeight, featured = false }: Extra = {},
): InstrumentSpec {
  const label = t(`events.details.fields.${key}`);
  const present = valueText !== DASH;
  const spokenValue = present
    ? [valueText, unit && t(`events.details.unitsSpoken.${unit}`)].filter(Boolean).join(' ')
    : t('events.details.notAvailable');
  const shownCaption = present && caption ? caption : null;
  return {
    key,
    label,
    valueText,
    unitText: present && unit ? t(`events.details.units.${unit}`) : null,
    caption: shownCaption,
    a11yLabel:
      `${label}: ${spokenValue}` + (shownCaption ? `, ${captionSpoken ?? shownCaption}` : ''),
    iconKey,
    iconWeight,
    featured,
  };
}

/** Every value of the data is missing (the source failed): the sheet has no cards. */
const isEmpty = (data: object) => Object.values(data).every((value) => value === null);

function launchSpecs(
  data: Extract<EventDetails, { category: 'launch' }>['technical_data'],
  t: TFunction,
) {
  return [
    card(t, 'status', 'Info', orDash(data.status, raw)),
    card(t, 'rocket', 'Rocket', orDash(data.rocket_name, raw), {
      caption: data.rocket_family ?? undefined,
    }),
    card(t, 'provider', 'Buildings', orDash(data.provider, raw)),
    card(t, 'missionType', 'Flag', orDash(data.mission_type, raw)),
    card(t, 'orbit', 'Globe', orDash(data.orbit, raw)),
    card(t, 'pad', 'MapPinLine', orDash(data.pad_name, raw)),
  ];
}

function lunarSpecs(
  data: Extract<EventDetails, { category: 'lunar' }>['technical_data'],
  t: TFunction,
  locale: string,
) {
  const illumination = card(
    t,
    'illumination',
    'Moon',
    orDash(data.illumination_pct, (v) => formatPercent(v, locale)),
    { featured: true },
  );
  const phaseLabel =
    data.illumination_pct !== null && data.waxing !== null
      ? t(data.waxing ? 'events.details.phase.waxing' : 'events.details.phase.waning')
      : null;
  const specs = [
    phaseLabel
      ? { ...illumination, a11yLabel: `${illumination.a11yLabel}, ${phaseLabel}` }
      : illumination,
    card(
      t,
      'distance',
      'Ruler',
      orDash(data.distance_km, (v) => formatInteger(v, locale)),
      {
        unit: 'km',
      },
    ),
    card(
      t,
      'angularDiameter',
      'Crosshair',
      orDash(data.angular_diameter_arcmin, (v) => formatDecimal(v, locale, 1)),
      { unit: 'arcmin' },
    ),
  ];
  // Not at an apsis is not a missing value: the card is left out.
  if (data.apsis !== null) {
    specs.push(card(t, 'apsis', 'Gauge', t(`events.details.apsis.${data.apsis}`)));
  }
  if (data.eclipse_type !== null) {
    const { icon, weight, nameKey } = eclipseIcon('lunar', data.eclipse_type);
    specs.push(
      card(t, 'eclipseType', icon, t(nameKey), { iconWeight: weight }),
      card(
        t,
        'umbralMagnitude',
        'CircleHalfTilt',
        orDash(data.umbral_magnitude, (v) => formatDecimal(v, locale, 3)),
      ),
      card(
        t,
        'penumbralMagnitude',
        'CircleDashed',
        orDash(data.penumbral_magnitude, (v) => formatDecimal(v, locale, 3)),
      ),
    );
  }
  return specs;
}

function meteorShowerSpecs(
  data: Extract<EventDetails, { category: 'meteor_shower' }>['technical_data'],
  t: TFunction,
  locale: string,
) {
  const { radiant_ra: ra, radiant_dec: dec } = data;
  const coordinates =
    ra !== null && dec !== null
      ? { ra: formatDecimal(ra, locale, 1), dec: formatDeclination(dec, locale) }
      : null;
  return [
    card(
      t,
      'zhr',
      'ShootingStar',
      orDash(data.zhr, (v) => formatInteger(v, locale)),
      {
        unit: 'zhr',
        featured: true,
      },
    ),
    card(
      t,
      'peak',
      'Calendar',
      orDash(data.peak, (v) => formatDate(v, locale)),
    ),
    card(
      t,
      'period',
      'CalendarBlank',
      orDash(data.period, (v) => formatPeriod(v, locale)),
    ),
    card(
      t,
      'radiant',
      'Crosshair',
      orDash(data.radiant_constellation, (code) =>
        t(`events.details.constellations.${code}`, { defaultValue: code }),
      ),
      {
        caption: coordinates ? t('events.details.radiantCoordinates', coordinates) : undefined,
        captionSpoken: coordinates
          ? t('events.details.radiantCoordinatesSpoken', coordinates)
          : undefined,
      },
    ),
    card(
      t,
      'velocity',
      'Lightning',
      orDash(data.entry_velocity_km_s, (v) => formatDecimal(v, locale, 1)),
      { unit: 'kmPerS' },
    ),
    card(
      t,
      'populationIndex',
      'Stack',
      orDash(data.population_index, (v) => formatDecimal(v, locale, 1)),
    ),
  ];
}

function solarSpecs(details: SolarDetails, t: TFunction) {
  const type = details.technical_data.eclipse_type;
  if (type === null) return [card(t, 'eclipseType', 'Sun', DASH, { featured: true })];
  const { icon, weight, nameKey } = eclipseIcon('solar', type);
  return [card(t, 'eclipseType', icon, t(nameKey), { iconWeight: weight, featured: true })];
}

/**
 * The cards of the technical data of an event, in order. Empty when the source gave no value at
 * all. For a solar eclipse they are the global ones: what is seen from a place is `solarLocalSpecs`.
 */
export function instrumentSpecs(details: EventDetails, t: TFunction, locale: string) {
  if (isEmpty(details.technical_data)) return [];
  switch (details.category) {
    case 'launch':
      return launchSpecs(details.technical_data, t);
    case 'lunar':
      return lunarSpecs(details.technical_data, t, locale);
    case 'meteor_shower':
      return meteorShowerSpecs(details.technical_data, t, locale);
    case 'solar':
      return solarSpecs(details, t);
  }
}

/** The cards of what is seen from the place asked for; empty when there is no such data. */
export function solarLocalSpecs(details: SolarDetails, t: TFunction, locale: string) {
  const local = details.technical_data.local;
  if (local === null || isEmpty(local)) return [];
  return [
    card(
      t,
      'obscuration',
      'Percent',
      // The API gives a fraction from 0 to 1.
      orDash(local.obscuration, (v) => formatPercent(v * 100, locale)),
      { featured: true },
    ),
    card(
      t,
      'magnitude',
      'CircleHalfTilt',
      orDash(local.magnitude, (v) => formatDecimal(v, locale, 3)),
    ),
    card(
      t,
      'maxTime',
      'Clock',
      orDash(local.max_time, (v) => formatDateTime(v, locale)),
    ),
    card(t, 'duration', 'Timer', orDash(local.duration, formatDuration), {
      caption: t('events.details.durationCaption'),
    }),
  ];
}
