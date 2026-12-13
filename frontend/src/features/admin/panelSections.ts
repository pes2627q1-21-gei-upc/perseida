import type { CurrentUser } from '../auth/api/getCurrentUser';

/** A section of the admin panel: a card on the home that opens its page. */
export interface PanelSection {
  /** Route of the section, under /panel. */
  href: string;
  /** i18n key of the name of the section. */
  titleKey: string;
  /** Roles that see the card; without it, whoever enters the panel sees it. */
  roles?: readonly CurrentUser['role'][];
}

/**
 * Sections of the panel. Each user story adds its own entry here (and its route in
 * `src/app/(admin)/panel/`): reports (TG-80), supervision and metrics (TG-79) and users (TG-78).
 */
export const PANEL_SECTIONS: readonly PanelSection[] = [
  { href: '/panel/moderation', titleKey: 'admin.moderation.title' },
  { href: '/panel/reports', titleKey: 'admin.reports.title' },
  { href: '/panel/supervision', titleKey: 'admin.supervision.title' },
  { href: '/panel/users', titleKey: 'admin.users.title', roles: ['admin'] },
];

/** The sections a role is allowed to see, in the same order. */
export function sectionsFor(
  sections: readonly PanelSection[],
  role: CurrentUser['role'],
): PanelSection[] {
  return sections.filter((section) => !section.roles || section.roles.includes(role));
}
