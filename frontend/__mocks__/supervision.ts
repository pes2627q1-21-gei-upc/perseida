import type { components } from '../src/shared/api/schema';

type UsageMetrics = components['schemas']['UsageMetricsResponse'];
type SupervisedEvent = components['schemas']['SupervisedEventResponse'];

export const mockMetrics: UsageMetrics = {
  generated_at: '2026-12-01T18:30:00Z',
  total_users: 1234,
  active_today: 87,
  active_last_7_days: 310,
  new_users: { last_7_days: 12, last_30_days: 45 },
  subscriptions: { last_7_days: 30, last_30_days: 120 },
  posts: { last_7_days: 8, last_30_days: 40 },
  outings: { last_7_days: 1, last_30_days: 5 },
  chat_messages: { last_7_days: 400, last_30_days: 1500 },
};

export function supervisedEvent(overrides: Partial<SupervisedEvent> = {}): SupervisedEvent {
  return {
    id: '01a1bd9a-0000-7000-8000-000000000001',
    title: 'Gemínides',
    category: 'meteor_shower',
    source: 'catalog',
    starts_at: '2026-12-14T02:00:00Z',
    ends_at: '2026-12-14T06:00:00Z',
    subscriptions: 4,
    posts: 1,
    outings: 0,
    ...overrides,
  };
}
