/** A section of the admin panel: a card on the home that opens its page. */
export interface PanelSection {
  /** Route of the section, under /panel. */
  href: string;
  /** i18n key of the name of the section. */
  titleKey: string;
}

/**
 * Sections of the panel. Each user story adds its own entry here (and its route in
 * `src/app/(admin)/panel/`): supervision and metrics (TG-79); users (TG-78) and reports
 * (TG-80) still to come.
 */
export const PANEL_SECTIONS: readonly PanelSection[] = [
  { href: '/panel/supervision', titleKey: 'admin.supervision.title' },
];
