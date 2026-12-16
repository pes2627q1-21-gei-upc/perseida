import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, within } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { makeAdminUser, makeAdminUserPage } from '../../../__mocks__/adminUsers';
import {
  makeModerationReview,
  makeModerationReviewPage,
} from '../../../__mocks__/moderationReviews';
import { jsonResponse } from '../../../__mocks__/profile';
import { makeReport, makeReportPage } from '../../../__mocks__/reports';
import { mockMetrics, supervisedEvent } from '../../../__mocks__/supervision';
import SupervisionRoute from '../../app/(admin)/panel/supervision';
import i18n from '../../shared/i18n';
import * as tokenStorage from '../auth/tokenStorage';
import { ReportsQueue } from '../reports/components/ReportsQueue';
import * as adminUsersApi from './api/adminUsers';
import { ModerationQueue } from '../moderation/components/ModerationQueue';
import { AdminShell } from './components/AdminShell';
import { NoAccessScreen } from './components/NoAccessScreen';
import { PanelHome } from './components/PanelHome';
import { UsersScreen } from './users/components/UsersScreen';

// Every text of the panel in the three languages (TG-77 criteri 7).
const TEXTS = {
  ca: {
    welcome: "Benvinguda al panell d'administració de Perseida",
    skip: 'Salta al contingut',
    logout: 'Tanca la sessió',
    noAccess: 'Sense accés',
  },
  es: {
    welcome: 'Bienvenida al panel de administración de Perseida',
    skip: 'Salta al contenido',
    logout: 'Cierra la sesión',
    noAccess: 'Sin acceso',
  },
  en: {
    welcome: 'Welcome to the Perseida admin panel',
    skip: 'Skip to content',
    logout: 'Sign out',
    noAccess: 'No access',
  },
} as const;

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
  usePathname: () => '/panel',
}));

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 1280, height: 800 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

function renderInProviders(children: React.ReactNode) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <SafeAreaProvider initialMetrics={SAFE_AREA}>{children}</SafeAreaProvider>
    </QueryClientProvider>,
  );
}

afterEach(async () => {
  jest.restoreAllMocks();
  await act(async () => {
    await i18n.changeLanguage('ca');
  });
});

describe('the panel changes language as a whole (TG-77 criteri 7)', () => {
  it.each(['ca', 'es', 'en'] as const)('shows the home and the top bar in %s', async (lang) => {
    await act(async () => {
      await i18n.changeLanguage(lang);
    });

    await renderInProviders(
      <AdminShell>
        <PanelHome />
      </AdminShell>,
    );

    expect(screen.getByRole('header', { name: TEXTS[lang].welcome })).toBeOnTheScreen();
    expect(screen.getByRole('link', { name: TEXTS[lang].skip })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: TEXTS[lang].logout })).toBeOnTheScreen();
  });

  it.each(['ca', 'es', 'en'] as const)('shows «sense accés» in %s', async (lang) => {
    await act(async () => {
      await i18n.changeLanguage(lang);
    });

    await renderInProviders(<NoAccessScreen />);

    expect(screen.getByRole('header', { name: TEXTS[lang].noAccess })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: TEXTS[lang].logout })).toBeOnTheScreen();
  });

  it('switches the text of a screen that is already open', async () => {
    await renderInProviders(
      <AdminShell>
        <PanelHome />
      </AdminShell>,
    );
    expect(screen.getByRole('header', { name: TEXTS.ca.welcome })).toBeOnTheScreen();

    await act(async () => {
      await i18n.changeLanguage('en');
    });

    expect(screen.getByRole('header', { name: TEXTS.en.welcome })).toBeOnTheScreen();
    expect(screen.queryByText(TEXTS.ca.welcome)).not.toBeOnTheScreen();
  });
});

// TG-95 criteris 4, 5 i 7: each section of the panel, already open, follows a change of language:
// its own texts, the values the server sends as codes (role, state, category, type, reason) and
// the dates, which take the format of the new language.
type Lang = 'ca' | 'es' | 'en';
const LANGS_AFTER_CA: Lang[] = ['en', 'es'];

async function switchTo(lang: Lang) {
  await act(async () => {
    await i18n.changeLanguage(lang);
  });
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Date as the panel shows it, built here with Intl (not with the code under test). */
const longDate = (iso: string, lang: Lang) =>
  new Intl.DateTimeFormat(lang, { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(iso));
const dateTime = (iso: string, lang: Lang) =>
  new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));

describe('a section that is open follows the change of language (TG-95 criteris 4, 5 i 7)', () => {
  beforeEach(() => {
    jest
      .spyOn(tokenStorage, 'getTokens')
      .mockResolvedValue({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  });

  it('TG-95 Criteri 7: users, with the role, the state and the date of sign-up', async () => {
    const created = '2026-03-05T10:00:00Z';
    jest.spyOn(adminUsersApi, 'listAdminUsers').mockResolvedValue(
      makeAdminUserPage([
        makeAdminUser(1, {
          display_name: 'Ana Pérez',
          role: 'admin',
          status: 'banned',
          created_at: created,
        }),
      ]),
    );
    const texts = {
      ca: { title: 'Usuaris', role: 'Administrador', status: 'Bloquejat' },
      es: { title: 'Usuarios', role: 'Administrador', status: 'Bloqueado' },
      en: { title: 'Users', role: 'Administrator', status: 'Blocked' },
    };
    await renderInProviders(<UsersScreen />);
    expect(await screen.findByText('Ana Pérez')).toBeOnTheScreen();

    for (const lang of ['ca', ...LANGS_AFTER_CA] as Lang[]) {
      await switchTo(lang);

      expect(screen.getByRole('header', { name: texts[lang].title })).toBeOnTheScreen();
      expect(screen.getAllByText(texts[lang].role).length).toBeGreaterThan(0);
      expect(screen.getAllByText(texts[lang].status).length).toBeGreaterThan(0);
      expect(
        screen.getAllByText(new RegExp(escape(longDate(created, lang)))).length,
      ).toBeGreaterThan(0);
    }
    // The format of the date really changes from one language to another.
    expect(longDate(created, 'ca')).not.toBe(longDate(created, 'en'));
  });

  it('TG-95 Criteri 7: supervision, with the category of the events', async () => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = new URL((input as Request).url);
      return url.pathname === '/api/admin/metrics'
        ? jsonResponse(mockMetrics)
        : jsonResponse({ items: [supervisedEvent()], next_cursor: null });
    });
    const texts = {
      ca: { title: 'Supervisió', category: "Pluja d'estels", users: 'Usuaris' },
      es: { title: 'Supervisión', category: 'Lluvia de estrellas', users: 'Usuarios' },
      en: { title: 'Supervision', category: 'Meteor shower', users: 'Users' },
    };
    await renderInProviders(<SupervisionRoute />);
    expect(await screen.findByText('Gemínides')).toBeOnTheScreen();

    for (const lang of ['ca', ...LANGS_AFTER_CA] as Lang[]) {
      await switchTo(lang);

      expect(screen.getByRole('header', { name: texts[lang].title })).toBeOnTheScreen();
      expect(screen.getByText(new RegExp(`^${escape(texts[lang].category)} · `))).toBeOnTheScreen();
      // The figures take the format of the language too (1.234, 1234, 1,234).
      const total = new Intl.NumberFormat(lang).format(mockMetrics.total_users);
      expect(screen.getByLabelText(`${texts[lang].users}: ${total}`)).toBeOnTheScreen();
    }
  });

  it('TG-95 Criteri 7: reports, with the type, the reason, the state filter and the date', async () => {
    const created = '2026-11-17T10:00:00Z';
    jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () =>
        jsonResponse(
          makeReportPage([
            makeReport(1, { content_type: 'post', reason: 'harassment', created_at: created }),
          ]),
        ),
      );
    const texts = {
      ca: { title: 'Denúncies', type: 'Publicació', reason: 'Assetjament', pending: 'Pendents' },
      es: { title: 'Denuncias', type: 'Publicación', reason: 'Acoso', pending: 'Pendientes' },
      en: { title: 'Reports', type: 'Post', reason: 'Harassment', pending: 'Pending' },
    };
    await renderInProviders(<ReportsQueue />);
    expect(await screen.findByText('Contingut denunciat 1')).toBeOnTheScreen();

    for (const lang of ['ca', ...LANGS_AFTER_CA] as Lang[]) {
      await switchTo(lang);

      const row = screen.getByTestId('report-row');
      expect(screen.getByRole('header', { name: texts[lang].title })).toBeOnTheScreen();
      expect(within(row).getByText(texts[lang].type)).toBeOnTheScreen();
      expect(within(row).getByText(texts[lang].reason)).toBeOnTheScreen();
      expect(within(row).getByText(dateTime(created, lang))).toBeOnTheScreen();
      expect(screen.getAllByText(texts[lang].pending).length).toBeGreaterThan(0);
    }
    expect(dateTime(created, 'ca')).not.toBe(dateTime(created, 'en'));
  });

  it('TG-812 Criteri 8: moderation queue, with title, type, edit tag, approve and date', async () => {
    const flagged = '2026-12-10T10:00:00Z';
    jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () =>
        jsonResponse(
          makeModerationReviewPage([
            makeModerationReview(1, { content_type: 'post', is_edit: true, flagged_at: flagged }),
          ]),
        ),
      );
    const texts = {
      ca: { title: 'Revisió de moderació', type: 'Publicació', edit: 'Edició', approve: 'Aprova' },
      es: {
        title: 'Revisión de moderación',
        type: 'Publicación',
        edit: 'Edición',
        approve: 'Aprueba',
      },
      en: { title: 'Moderation review', type: 'Post', edit: 'Edit', approve: 'Approve' },
    };
    await renderInProviders(<ModerationQueue />);
    expect(await screen.findByText('Contingut en revisió 1')).toBeOnTheScreen();

    for (const lang of ['ca', ...LANGS_AFTER_CA] as Lang[]) {
      await switchTo(lang);

      const row = screen.getByTestId('moderation-row');
      expect(screen.getByRole('header', { name: texts[lang].title })).toBeOnTheScreen();
      expect(within(row).getByText(texts[lang].type)).toBeOnTheScreen();
      expect(within(row).getByText(texts[lang].edit)).toBeOnTheScreen();
      expect(within(row).getByText(dateTime(flagged, lang))).toBeOnTheScreen();
      expect(within(row).getByText(texts[lang].approve)).toBeOnTheScreen();
    }
    expect(dateTime(flagged, 'ca')).not.toBe(dateTime(flagged, 'en'));
  });
});
