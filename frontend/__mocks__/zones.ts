// Simulated recommended zones for the zones tests (TG-72). Same shape as RecommendedZone of the
// API, already in the order of the API (best score first). Synthetic data: no real place.

import type { RecommendedZone } from '../src/features/zones/api/recommendedZones';

export const darkValley = {
  id: 'zone-1',
  name: "Vall fosca d'exemple",
  latitude: 41.9,
  longitude: 1.9,
  distance_km: 12.5,
  cloud_coverage: 23,
  light_pollution: 'low',
  recommendation_score: 87,
} satisfies RecommendedZone;

export const hillTop = {
  id: 'zone-2',
  name: "Turó d'exemple",
  latitude: 41.6,
  longitude: 2.0,
  distance_km: 31,
  cloud_coverage: 58,
  light_pollution: 'medium',
  recommendation_score: 64,
} satisfies RecommendedZone;

export const cityPark = {
  id: 'zone-3',
  name: "Parc urbà d'exemple",
  latitude: 41.41,
  longitude: 2.17,
  distance_km: 0.8,
  cloud_coverage: 91,
  light_pollution: 'high',
  recommendation_score: 12,
} satisfies RecommendedZone;

export const zones: RecommendedZone[] = [darkValley, hillTop, cityPark];
