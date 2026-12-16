import { render, screen } from '@testing-library/react-native';

import type { AdminUser } from '../../api/adminUsers';

// Imported inside each test so a missing module fails that test (red), not the whole file.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const load = (): typeof import('./SuspensionDetail') => require('./SuspensionDetail');

type Suspension = NonNullable<AdminUser['suspension']>;

const ADMIN_ID = '00000000-0000-4000-8000-0000000000ad';

const SUSPENSION: Suspension = {
  reason: 'Missatges repetits al xat',
  at: '2026-11-20T08:30:00Z',
  by: ADMIN_ID,
  by_display_name: 'Marta Admin',
};

async function renderDetail(suspension: Suspension) {
  const { SuspensionDetail } = load();
  return render(<SuspensionDetail suspension={suspension} />);
}

describe('SuspensionDetail (TG-78 TG-691)', () => {
  it('shows the reason of the suspension', async () => {
    await renderDetail(SUSPENSION);

    expect(screen.getByText(/Missatges repetits al xat/)).toBeOnTheScreen();
  });

  it('shows the date of the suspension in the language of the app', async () => {
    await renderDetail(SUSPENSION);

    expect(screen.getByText(/20 de novembre d(e|el) 2026/)).toBeOnTheScreen();
  });

  it('says who did it by the name of the administrator', async () => {
    await renderDetail(SUSPENSION);

    expect(screen.getByText(/per Marta Admin/)).toBeOnTheScreen();
  });

  it('says «per un administrador» when the administrator has no name', async () => {
    await renderDetail({ ...SUSPENSION, by_display_name: null });

    expect(screen.getByText(/per un administrador/)).toBeOnTheScreen();
  });

  it('says «per un administrador» when the administrator is not known', async () => {
    await renderDetail({ ...SUSPENSION, by: null, by_display_name: null });

    expect(screen.getByText(/per un administrador/)).toBeOnTheScreen();
  });

  it('says «per un administrador» when there is a name but no id (no name without who)', async () => {
    await renderDetail({ ...SUSPENSION, by: null, by_display_name: 'Marta Admin' });

    expect(screen.getByText(/per un administrador/)).toBeOnTheScreen();
    expect(screen.queryByText(/Marta Admin/)).toBeNull();
  });

  it('never shows the id of the administrator', async () => {
    await renderDetail({ ...SUSPENSION, by_display_name: null });

    expect(JSON.stringify(screen.toJSON())).not.toContain(ADMIN_ID);
  });

  it('shows the reason as plain text: markup and special characters are not interpreted (ADR-0024)', async () => {
    const reason = '<b>Spam</b> & "enllaços" <script>alert(1)</script>';

    await renderDetail({ ...SUSPENSION, reason });

    // The tags are shown as they were typed, not as bold text or as a script.
    expect(
      screen.getByText(new RegExp(reason.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))),
    ).toBeOnTheScreen();
  });
});
