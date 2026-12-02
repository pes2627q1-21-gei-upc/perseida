// Simulated sheets of an event (TG-55). Same shape as GET /api/events/{event_id}/details.
import type {
  LaunchDetails,
  LunarDetails,
  MeteorShowerDetails,
  SolarDetails,
} from '../src/features/events/api/getEventDetails';

const explanation = {
  title: 'How a rocket reaches space',
  body: 'Plain text that explains what happens, in the language asked for.',
};

export const launchDetails: LaunchDetails = {
  event_id: '01a19288-a3f6-7576-a37b-8926ca81b8fe',
  category: 'launch',
  technical_data: {
    rocket_name: 'Falcon 9 Block 5',
    rocket_family: 'Falcon',
    provider: 'SpaceX',
    status: 'Go for Launch',
    mission_type: 'Communications',
    orbit: 'Low Earth Orbit',
    pad_name: 'Space Launch Complex 40',
  },
  explanation,
};

export const lunarDetails: LunarDetails = {
  event_id: '01a19288-a3f6-7576-a37b-89276502d574',
  category: 'lunar',
  technical_data: {
    illumination_pct: 99.9,
    distance_km: 363300,
    angular_diameter_arcmin: 32.9,
    apsis: 'perigee',
    waxing: true,
    eclipse_type: null,
    umbral_magnitude: null,
    penumbral_magnitude: null,
  },
  explanation,
};

export const lunarEclipseDetails: LunarDetails = {
  ...lunarDetails,
  technical_data: {
    ...lunarDetails.technical_data,
    apsis: null,
    eclipse_type: 'Total',
    umbral_magnitude: 1.2,
    penumbral_magnitude: 2.2,
  },
};

export const meteorShowerDetails: MeteorShowerDetails = {
  event_id: '01a19288-a3f6-7576-a37b-8929dd7f497f',
  category: 'meteor_shower',
  technical_data: {
    zhr: 15,
    peak: '2026-11-17',
    period: { start: '2026-11-06', end: '2026-11-30' },
    radiant_constellation: 'Leo',
    radiant_ra: 152.1,
    radiant_dec: 22,
    entry_velocity_km_s: 71,
    population_index: 2.5,
  },
  explanation,
};

export const solarDetails: SolarDetails = {
  event_id: '01a19288-a3f6-7576-a37b-892803b0d593',
  category: 'solar',
  technical_data: {
    eclipse_type: 'total',
    local: {
      magnitude: 1.03,
      obscuration: 1,
      duration: 4789,
      max_time: '2026-08-12T18:30:11Z',
    },
  },
  explanation,
};

export const solarGlobalDetails: SolarDetails = {
  ...solarDetails,
  technical_data: { eclipse_type: 'partial', local: null },
};
