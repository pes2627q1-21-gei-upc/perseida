import ReportsRoute from '../../app/(admin)/panel/reports';
import { ReportsQueue } from '../reports/components/ReportsQueue';

// The routes of the panel only point at their screen (expo-router draws the default export).
describe('routes of the admin panel (src/app/(admin)/panel)', () => {
  it('draws the reports queue on /panel/reports (TG-80 criteri 5)', () => {
    expect(ReportsRoute).toBe(ReportsQueue);
  });
});
