import type { TFunction } from 'i18next';

import {
  launchDetails,
  lunarDetails,
  lunarEclipseDetails,
  meteorShowerDetails,
  solarDetails,
  solarGlobalDetails,
} from '../../../../__mocks__/eventDetails';
import i18n from '../../../shared/i18n';
import type { EventDetails } from '../api/getEventDetails';
import { formatDateTime } from './formatters';
import { type InstrumentSpec, instrumentSpecs, solarLocalSpecs } from './instrumentSpecs';

// A t that shows the key and the options, so the tests see which text each card asks for.
const t = ((key: string, options?: object) =>
  options ? `${key}${JSON.stringify(options)}` : key) as unknown as TFunction;

const F = (name: string) => `events.details.fields.${name}`;

function card(
  key: string,
  iconKey: InstrumentSpec['iconKey'],
  valueText: string,
  extra: Partial<InstrumentSpec> = {},
): InstrumentSpec {
  return {
    key,
    label: F(key),
    valueText,
    unitText: null,
    caption: null,
    a11yLabel: `${F(key)}: ${valueText}`,
    iconKey,
    featured: false,
    ...extra,
  };
}

function withUnit(unit: string, spec: InstrumentSpec): InstrumentSpec {
  return {
    ...spec,
    unitText: `events.details.units.${unit}`,
    a11yLabel: `${spec.label}: ${spec.valueText} events.details.unitsSpoken.${unit}`,
  };
}

// What the mock t answers for a constellation: its key, with the code as the fallback text.
const constellation = (code: string) =>
  `events.details.constellations.${code}{"defaultValue":"${code}"}`;

const DASH = '—';
const missing = (key: string, iconKey: InstrumentSpec['iconKey'], extra = {}) =>
  card(key, iconKey, DASH, { a11yLabel: `${F(key)}: events.details.notAvailable`, ...extra });

describe('instrumentSpecs of a launch', () => {
  it('lists status, rocket, provider, mission, orbit and pad in order, as the provider writes them', () => {
    expect(instrumentSpecs(launchDetails, t, 'en')).toEqual([
      card('status', 'Info', 'Go for Launch'),
      card('rocket', 'Rocket', 'Falcon 9 Block 5', {
        caption: 'Falcon',
        a11yLabel: `${F('rocket')}: Falcon 9 Block 5, Falcon`,
      }),
      card('provider', 'Buildings', 'SpaceX'),
      card('missionType', 'Flag', 'Communications'),
      card('orbit', 'Globe', 'Low Earth Orbit'),
      card('pad', 'MapPinLine', 'Space Launch Complex 40'),
    ]);
  });

  it('shows a dash, with no caption, for what the source does not give', () => {
    const partial: EventDetails = {
      ...launchDetails,
      technical_data: {
        ...launchDetails.technical_data,
        rocket_name: null,
        orbit: null,
      },
    };

    const specs = instrumentSpecs(partial, t, 'en');

    expect(specs[1]).toEqual(missing('rocket', 'Rocket'));
    expect(specs[4]).toEqual(missing('orbit', 'Globe'));
    expect(specs).toHaveLength(6);
  });
});

describe('instrumentSpecs of the Moon', () => {
  it('lists illumination, distance, angular diameter and apsis', () => {
    expect(instrumentSpecs(lunarDetails, t, 'en')).toEqual([
      card('illumination', 'Moon', '100%', {
        featured: true,
        a11yLabel: `${F('illumination')}: 100%, events.details.phase.waxing`,
      }),
      withUnit('km', card('distance', 'Ruler', '363,300')),
      withUnit('arcmin', card('angularDiameter', 'Crosshair', '32.9')),
      card('apsis', 'Gauge', 'events.details.apsis.perigee'),
    ]);
  });

  it('leaves out the apsis card when the Moon is not at an apsis', () => {
    const specs = instrumentSpecs(
      { ...lunarDetails, technical_data: { ...lunarDetails.technical_data, apsis: null } },
      t,
      'en',
    );

    expect(specs.map((spec) => spec.key)).toEqual(['illumination', 'distance', 'angularDiameter']);
  });

  it('adds the eclipse type and its magnitudes only when there is an eclipse', () => {
    const specs = instrumentSpecs(lunarEclipseDetails, t, 'en');

    expect(specs.slice(3)).toEqual([
      card('eclipseType', 'Moon', 'events.details.eclipse.lunar.total', { iconWeight: 'fill' }),
      card('umbralMagnitude', 'CircleHalfTilt', '1.200'),
      card('penumbralMagnitude', 'CircleDashed', '2.200'),
    ]);
  });

  it('shows a dash for a magnitude the source does not give', () => {
    const specs = instrumentSpecs(
      {
        ...lunarEclipseDetails,
        technical_data: { ...lunarEclipseDetails.technical_data, umbral_magnitude: null },
      },
      t,
      'en',
    );

    expect(specs.find((spec) => spec.key === 'umbralMagnitude')).toEqual(
      missing('umbralMagnitude', 'CircleHalfTilt'),
    );
  });

  it('keeps zero as a value', () => {
    const specs = instrumentSpecs(
      { ...lunarDetails, technical_data: { ...lunarDetails.technical_data, illumination_pct: 0 } },
      t,
      'en',
    );

    expect(specs[0]).toMatchObject({ valueText: '0%' });
  });
});

describe('instrumentSpecs of a meteor shower', () => {
  it('lists ZHR, peak, period, radiant, velocity and population index', () => {
    expect(instrumentSpecs(meteorShowerDetails, t, 'en')).toEqual([
      withUnit('zhr', card('zhr', 'ShootingStar', '15', { featured: true })),
      card('peak', 'Calendar', 'Nov 17, 2026'),
      card('period', 'CalendarBlank', 'Nov 6, 2026 – Nov 30, 2026'),
      card('radiant', 'Crosshair', constellation('Leo'), {
        caption: 'events.details.radiantCoordinates{"ra":"152.1","dec":"+22.0"}',
        a11yLabel:
          `${F('radiant')}: ${constellation('Leo')}, ` +
          'events.details.radiantCoordinatesSpoken{"ra":"152.1","dec":"+22.0"}',
      }),
      withUnit('kmPerS', card('velocity', 'Lightning', '71.0')),
      card('populationIndex', 'Stack', '2.5'),
    ]);
  });

  it('shows a dash for the period and the radiant when the source gives none', () => {
    const specs = instrumentSpecs(
      {
        ...meteorShowerDetails,
        technical_data: {
          ...meteorShowerDetails.technical_data,
          period: null,
          radiant_constellation: null,
          radiant_ra: null,
        },
      },
      t,
      'en',
    );

    expect(specs[2]).toEqual(missing('period', 'CalendarBlank'));
    expect(specs[3]).toEqual(missing('radiant', 'Crosshair'));
  });

  it('writes no coordinates when only one of them is known', () => {
    const specs = instrumentSpecs(
      {
        ...meteorShowerDetails,
        technical_data: { ...meteorShowerDetails.technical_data, radiant_dec: null },
      },
      t,
      'en',
    );

    expect(specs[3]).toEqual(card('radiant', 'Crosshair', constellation('Leo')));
  });
});

describe('instrumentSpecs of a solar eclipse', () => {
  it('lists only the eclipse type: what is seen from a place has its own list', () => {
    expect(instrumentSpecs(solarDetails, t, 'en')).toEqual([
      card('eclipseType', 'Circle', 'events.details.eclipse.solar.total', {
        iconWeight: 'fill',
        featured: true,
      }),
    ]);
  });

  it('shows a dash with the Sun when the type is unknown but the place is known', () => {
    const specs = instrumentSpecs(
      { ...solarDetails, technical_data: { ...solarDetails.technical_data, eclipse_type: null } },
      t,
      'en',
    );

    expect(specs).toEqual([missing('eclipseType', 'Sun', { featured: true })]);
  });

  it('lists obscuration, magnitude, maximum and duration of the place', () => {
    const maxTime = formatDateTime('2026-08-12T18:30:11Z', 'en');

    expect(solarLocalSpecs(solarDetails, t, 'en')).toEqual([
      card('obscuration', 'Percent', '100%', { featured: true }),
      card('magnitude', 'CircleHalfTilt', '1.030'),
      card('maxTime', 'Clock', maxTime),
      card('duration', 'Timer', '1 h 19 min 49 s', {
        caption: 'events.details.durationCaption',
        a11yLabel: `${F('duration')}: 1 h 19 min 49 s, events.details.durationCaption`,
      }),
    ]);
  });

  it('turns the fraction of the API into a percentage', () => {
    const half: EventDetails = {
      ...solarDetails,
      technical_data: {
        ...solarDetails.technical_data,
        local: { magnitude: 0.5, obscuration: 0.45, duration: 59, max_time: null },
      },
    };

    const specs = solarLocalSpecs(half as typeof solarDetails, t, 'en');

    expect(specs[0]?.valueText).toBe('45%');
    expect(specs[2]).toEqual(missing('maxTime', 'Clock'));
    expect(specs[3]).toMatchObject({ valueText: '59 s' });
  });

  it('has no local cards when the place is not known', () => {
    expect(solarLocalSpecs(solarGlobalDetails, t, 'en')).toEqual([]);
  });
});

describe('instrumentSpecs without data', () => {
  it('is empty when the source gives nothing', () => {
    const nothing: EventDetails = {
      ...lunarDetails,
      technical_data: {
        illumination_pct: null,
        distance_km: null,
        angular_diameter_arcmin: null,
        apsis: null,
        waxing: null,
        eclipse_type: null,
        umbral_magnitude: null,
        penumbral_magnitude: null,
      },
    };

    expect(instrumentSpecs(nothing, t, 'en')).toEqual([]);
  });

  it('is empty for a solar eclipse without type or place', () => {
    const nothing: EventDetails = {
      ...solarDetails,
      technical_data: { eclipse_type: null, local: null },
    };

    expect(instrumentSpecs(nothing, t, 'en')).toEqual([]);
    expect(solarLocalSpecs(nothing as typeof solarDetails, t, 'en')).toEqual([]);
  });

  it('is empty for a place with no values', () => {
    const nothing = {
      ...solarDetails,
      technical_data: {
        eclipse_type: 'total' as const,
        local: { magnitude: null, obscuration: null, duration: null, max_time: null },
      },
    };

    expect(solarLocalSpecs(nothing, t, 'en')).toEqual([]);
  });
});

describe('instrumentSpecs in every language', () => {
  const sheets: [string, EventDetails][] = [
    ['launch', launchDetails],
    ['moon', lunarDetails],
    ['lunar eclipse', lunarEclipseDetails],
    ['meteor shower', meteorShowerDetails],
    ['solar eclipse', solarDetails],
  ];

  it.each(['ca', 'es', 'en'])('%s has every text of every card', (language) => {
    const fixedT = i18n.getFixedT(language);

    for (const [, details] of sheets) {
      const specs = [
        ...instrumentSpecs(details, fixedT, language),
        ...(details.category === 'solar' ? solarLocalSpecs(details, fixedT, language) : []),
      ];
      for (const spec of specs) {
        expect(JSON.stringify(spec)).not.toContain('events.details');
      }
    }
  });

  it('reads a card the way a screen reader should, in Catalan', () => {
    const fixedT = i18n.getFixedT('ca');

    const [, distance] = instrumentSpecs(lunarDetails, fixedT, 'ca');

    expect(distance?.a11yLabel).toBe('Distància: 363.300 quilòmetres');
  });

  it.each([
    ['ca', 'Bessons'],
    ['es', 'Géminis'],
    ['en', 'Gemini'],
  ])('names the radiant constellation, in %s', (language, name) => {
    const specs = instrumentSpecs(
      {
        ...meteorShowerDetails,
        technical_data: { ...meteorShowerDetails.technical_data, radiant_constellation: 'Gem' },
      },
      i18n.getFixedT(language),
      language,
    );

    expect(specs[3]?.valueText).toBe(name);
    expect(specs[3]?.a11yLabel).toContain(`: ${name}, `);
  });

  it.each([
    ['ca', 'Óssa Menor'],
    ['es', 'Osa Menor'],
    ['en', 'Ursa Minor'],
  ])('names the Little Bear (UMi), in %s', (language, name) => {
    const specs = instrumentSpecs(
      {
        ...meteorShowerDetails,
        technical_data: { ...meteorShowerDetails.technical_data, radiant_constellation: 'UMi' },
      },
      i18n.getFixedT(language),
      language,
    );

    expect(specs[3]?.valueText).toBe(name);
  });

  it('falls back to the raw code of a constellation it has no name for', () => {
    const specs = instrumentSpecs(
      {
        ...meteorShowerDetails,
        technical_data: { ...meteorShowerDetails.technical_data, radiant_constellation: 'Xyz' },
      },
      i18n.getFixedT('ca'),
      'ca',
    );

    expect(specs[3]?.valueText).toBe('Xyz');
  });

  it('says a value is not available, in Spanish', () => {
    const fixedT = i18n.getFixedT('es');
    const [specs] = [
      instrumentSpecs(
        { ...lunarDetails, technical_data: { ...lunarDetails.technical_data, distance_km: null } },
        fixedT,
        'es',
      ),
    ];

    expect(specs[1]?.a11yLabel).toBe('Distancia: no disponible');
  });
});
