import ModerationRoute from '../../app/(admin)/panel/moderation';
import ReportsRoute from '../../app/(admin)/panel/reports';
import { ModerationQueue } from '../moderation/components/ModerationQueue';
import { ReportsQueue } from '../reports/components/ReportsQueue';

// The routes of the panel only point at their screen (expo-router draws the default export).
describe('routes of the admin panel (src/app/(admin)/panel)', () => {
  it('draws the reports queue on /panel/reports (TG-80 criteri 5)', () => {
    expect(ReportsRoute).toBe(ReportsQueue);
  });

  it('draws the moderation review queue on /panel/moderation (TG-812)', () => {
    expect(ModerationRoute).toBe(ModerationQueue);
  });
});
