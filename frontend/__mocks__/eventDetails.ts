// Simulated sheets of an event (TG-55). Same shape as GET /api/events/{event_id}/details.
import type { LunarDetails, SolarDetails } from '../src/features/events/api/getEventDetails';

const explanation = {
  title: 'How a rocket reaches space',
  body: 'Plain text that explains what happens, in the language asked for.',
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
