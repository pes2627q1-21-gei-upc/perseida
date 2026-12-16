import { PANEL_SECTIONS, type PanelSection, sectionsFor } from './panelSections';

describe('PANEL_SECTIONS (TG-78 TG-691)', () => {
  it('registers the users section, for admins only', () => {
    expect(PANEL_SECTIONS).toContainEqual({
      href: '/panel/users',
      titleKey: 'admin.users.title',
      roles: ['admin'],
    });
  });

  it('registers the moderation review section for moderators and admins (TG-812)', () => {
    expect(PANEL_SECTIONS).toContainEqual({
      href: '/panel/moderation',
      titleKey: 'admin.moderation.title',
    });
  });
});

describe('sectionsFor (TG-78 TG-691)', () => {
  const OPEN: PanelSection = { href: '/panel/oberta', titleKey: 'admin.noAccess.title' };
  const ADMIN_ONLY: PanelSection = {
    href: '/panel/admin',
    titleKey: 'auth.logout',
    roles: ['admin'],
  };
  const STAFF: PanelSection = {
    href: '/panel/staff',
    titleKey: 'admin.skipToContent',
    roles: ['admin', 'moderator'],
  };
  const ALL = [OPEN, ADMIN_ONLY, STAFF];

  it('keeps a section without roles for anyone who enters the panel', () => {
    expect(sectionsFor([OPEN], 'moderator')).toEqual([OPEN]);
    expect(sectionsFor([OPEN], 'admin')).toEqual([OPEN]);
  });

  it('shows an admin every section whose roles include admin', () => {
    expect(sectionsFor(ALL, 'admin')).toEqual([OPEN, ADMIN_ONLY, STAFF]);
  });

  it('hides from a moderator the sections that are for admins only', () => {
    expect(sectionsFor(ALL, 'moderator')).toEqual([OPEN, STAFF]);
  });

  it('hides every restricted section from a plain user', () => {
    expect(sectionsFor(ALL, 'user')).toEqual([OPEN]);
  });

  it('keeps the order of the sections and does not change the list it is given', () => {
    const input = [STAFF, OPEN, ADMIN_ONLY];

    expect(sectionsFor(input, 'admin')).toEqual([STAFF, OPEN, ADMIN_ONLY]);
    expect(input).toEqual([STAFF, OPEN, ADMIN_ONLY]);
  });
});
