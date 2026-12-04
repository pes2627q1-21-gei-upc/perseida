import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { StyleSheet, Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { makeAdminUser, makeAdminUserPage } from '../../../../../__mocks__/adminUsers';
import i18n from '../../../../shared/i18n';
import { AppError } from '../../../../shared/errors';
import { breakpoints, touch } from '../../../../shared/theme';
import * as adminUsersApi from '../../api/adminUsers';
import type { AdminUser } from '../../api/adminUsers';

// The width of the window decides between the table and the cards (breakpoints.tablet).
let mockWidth = 1280;
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: mockWidth, height: 800, scale: 1, fontScale: 1 }),
}));

// Imported inside each test so a missing module fails that test (red), not the whole file.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const load = (): typeof import('./UsersScreen') => require('./UsersScreen');

// Synthetic accounts: an admin with a picture, a moderator without name and a suspended account.
const ANA = makeAdminUser(1, {
  display_name: 'Ana Pérez',
  email: 'ana@example.test',
  role: 'admin',
  avatar_url: 'https://lh3.example.test/ana.png',
  created_at: '2026-03-05T10:00:00Z',
});
const NONAME = makeAdminUser(2, {
  display_name: null,
  email: 'marta@example.test',
  role: 'moderator',
  created_at: '2026-04-10T10:00:00Z',
});
const SUSPENDED = makeAdminUser(3, {
  display_name: 'Pol Vidal',
  email: 'pol@example.test',
  status: 'suspended',
  suspension: {
    reason: 'Missatges repetits al xat',
    at: '2026-11-20T08:30:00Z',
    by: '00000000-0000-4000-8000-0000000000ad',
    by_display_name: 'Marta Admin',
  },
});
const BANNED = makeAdminUser(4, {
  display_name: 'Eva Soler',
  email: 'eva@example.test',
  status: 'banned',
});
const FOUR = [ANA, NONAME, SUSPENDED, BANNED];

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 1280, height: 800 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

let client: QueryClient;
let api: jest.SpyInstance;

beforeEach(() => {
  mockWidth = 1280;
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  api = jest.spyOn(adminUsersApi, 'listAdminUsers');
});

afterEach(async () => {
  client.clear();
  jest.restoreAllMocks();
  await i18n.changeLanguage('ca');
});

async function renderScreen(props: { renderActions?: (user: AdminUser) => ReactNode } = {}) {
  const { UsersScreen } = load();
  return render(
    <QueryClientProvider client={client}>
      <SafeAreaProvider initialMetrics={SAFE_AREA}>
        <UsersScreen {...props} />
      </SafeAreaProvider>
    </QueryClientProvider>,
  );
}

/** Filters of the nth call to the API, and the cursor it asked for. */
const filtersOf = (n: number) => api.mock.calls[n][0] as adminUsersApi.AdminUsersFilters;
const cursorOf = (n: number) => api.mock.calls[n][1] as string | undefined;
const lastFilters = () => filtersOf(api.mock.calls.length - 1);

const pause = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

/** Every prop `horizontal` found in the rendered tree (a horizontal scroll). */
function horizontalScrolls(node: unknown): number {
  if (!node || typeof node !== 'object') return 0;
  const { props, children } = node as {
    props?: Record<string, unknown>;
    children?: unknown[];
  };
  const own = props?.horizontal === true ? 1 : 0;
  return own + (children ?? []).reduce<number>((sum, child) => sum + horizontalScrolls(child), 0);
}

describe('UsersScreen: data and states (TG-78 TG-691)', () => {
  it('has a page heading', async () => {
    api.mockResolvedValue(makeAdminUserPage(FOUR));

    await renderScreen();

    expect(screen.getByRole('header', { name: 'Usuaris' })).toBeOnTheScreen();
  });

  it('asks for the first page without filters', async () => {
    api.mockResolvedValue(makeAdminUserPage(FOUR));

    await renderScreen();

    await waitFor(() => expect(api).toHaveBeenCalledTimes(1));
    expect(filtersOf(0).q).toBeFalsy();
    expect(filtersOf(0).status).toBeUndefined();
    expect(cursorOf(0)).toBeUndefined();
  });

  it('shows a loading state, with its label, while the first page comes', async () => {
    api.mockReturnValue(new Promise(() => {}));

    await renderScreen();

    expect(screen.getByLabelText('Carregant els usuaris')).toBeOnTheScreen();
  });

  it('keeps the search field and the filter while it loads, so the person can change them', async () => {
    api.mockReturnValue(new Promise(() => {}));

    await renderScreen();

    expect(screen.getByLabelText('Cerca usuaris')).toBeOnTheScreen();
    expect(screen.getByLabelText('Filtra per estat')).toHaveProp('accessibilityRole', 'radiogroup');
  });

  it('says there are no users when the list is empty and no search or filter is on', async () => {
    api.mockResolvedValue(makeAdminUserPage([]));

    await renderScreen();

    expect(await screen.findByText('Encara no hi ha cap usuari.')).toBeOnTheScreen();
    expect(screen.getByLabelText('Cerca usuaris')).toBeOnTheScreen();
  });

  it('says there are no results for the criteria when a search is on and nothing matches', async () => {
    api.mockResolvedValueOnce(makeAdminUserPage(FOUR)).mockResolvedValue(makeAdminUserPage([]));
    await renderScreen();
    await screen.findByTestId('users-table');

    await fireEvent.changeText(screen.getByLabelText('Cerca usuaris'), 'zzz');

    expect(
      await screen.findByText('No hi ha cap usuari per a aquests criteris.'),
    ).toBeOnTheScreen();
    expect(screen.queryByText('Encara no hi ha cap usuari.')).toBeNull();
  });

  it('says there are no results for the criteria when a state filter is on and nothing matches', async () => {
    api.mockResolvedValueOnce(makeAdminUserPage(FOUR)).mockResolvedValue(makeAdminUserPage([]));
    await renderScreen();
    await screen.findByTestId('users-table');

    await fireEvent.press(screen.getByRole('radio', { name: 'Bloquejats' }));

    expect(
      await screen.findByText('No hi ha cap usuari per a aquests criteris.'),
    ).toBeOnTheScreen();
  });

  it('shows the message of the error with «Torna-ho a provar», and it asks again', async () => {
    const network = new AppError({ kind: 'network', code: 'NETWORK_ERROR', retryable: true });
    // One retry of the hook, then the error reaches the screen; the third answer is the retry.
    api
      .mockRejectedValueOnce(network)
      .mockRejectedValueOnce(network)
      .mockResolvedValue(makeAdminUserPage(FOUR));
    await renderScreen();

    expect(await screen.findByText(i18n.t('errors.NETWORK_ERROR'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Torna-ho a provar' }));

    expect(await screen.findByTestId('users-table')).toBeOnTheScreen();
    expect(screen.queryByText(i18n.t('errors.NETWORK_ERROR'))).toBeNull();
  });

  it('offers no retry for an error that retrying will not fix', async () => {
    api.mockRejectedValue(
      new AppError({ kind: 'http', code: 'FORBIDDEN', status: 403, retryable: false }),
    );

    await renderScreen();

    expect(await screen.findByText(i18n.t('errors.FORBIDDEN'))).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Torna-ho a provar' })).toBeNull();
  });
});

describe('UsersScreen: search and filter (TG-78 TG-691)', () => {
  beforeEach(() => {
    api.mockResolvedValue(makeAdminUserPage(FOUR));
  });

  it('labels the search field and announces it as a search', async () => {
    await renderScreen();

    const input = screen.getByRole('search', { name: 'Cerca usuaris' });
    expect(input).toBeOnTheScreen();
    expect(screen.getByLabelText('Cerca usuaris')).toBe(input);
  });

  it('gives the search field a touch target of at least touch.min', async () => {
    await renderScreen();

    const style = StyleSheet.flatten(screen.getByLabelText('Cerca usuaris').props.style);
    expect(style.minHeight ?? style.height).toBeGreaterThanOrEqual(touch.min);
  });

  it('waits 300 ms after the last key before it searches', async () => {
    await renderScreen();
    await screen.findByTestId('users-table');

    await fireEvent.changeText(screen.getByLabelText('Cerca usuaris'), 'ana');
    await pause(150);
    expect(lastFilters().q).toBeFalsy();

    await waitFor(() => expect(lastFilters().q).toBe('ana'));
  });

  it('does not search for each key: only the last text of a fast typist goes to the API', async () => {
    await renderScreen();
    await screen.findByTestId('users-table');
    const input = screen.getByLabelText('Cerca usuaris');

    await fireEvent.changeText(input, 'a');
    await pause(100);
    await fireEvent.changeText(input, 'an');
    await pause(100);
    await fireEvent.changeText(input, 'ana');

    await waitFor(() => expect(lastFilters().q).toBe('ana'));
    const asked = api.mock.calls.map(([filters]) => filters.q);
    expect(asked).not.toContain('a');
    expect(asked).not.toContain('an');
  });

  // Review de la #231: the API takes `q` up to 100 characters and answers 422 beyond (contract).
  it('does not let the search go beyond the 100 characters the API takes', async () => {
    await renderScreen();
    await screen.findByTestId('users-table');
    const input = screen.getByLabelText('Cerca usuaris');

    expect(input).toHaveProp('maxLength', 100);
    await fireEvent.changeText(input, 'a'.repeat(101));

    expect(input).toHaveDisplayValue('a'.repeat(100));
    await waitFor(() => expect(lastFilters().q).toBe('a'.repeat(100)));
    expect(api.mock.calls.map(([filters]) => filters.q?.length ?? 0)).not.toContain(101);
  });

  // Review de la #231: at 360 px the four states do not fit in one line («Suspendidos» and
  // «Bloqueados» were cut, seen in the browser), so the filter wraps into a second one.
  it('lets the state filter go on to a second line, so its four texts fit in a narrow screen', async () => {
    await renderScreen();

    const filter = screen.getByLabelText('Filtra per estat');

    expect(StyleSheet.flatten(filter.props.style).flexWrap).toBe('wrap');
  });

  it('keeps the text in the field while the results of the search load', async () => {
    await renderScreen();
    await screen.findByTestId('users-table');
    api.mockReturnValue(new Promise(() => {}));

    await fireEvent.changeText(screen.getByLabelText('Cerca usuaris'), 'ana');
    await waitFor(() => expect(lastFilters().q).toBe('ana'));

    expect(screen.getByLabelText('Cerca usuaris')).toHaveDisplayValue('ana');
  });

  it('has the four states in a group, «Tots» chosen at first', async () => {
    await renderScreen();

    expect(screen.getByLabelText('Filtra per estat')).toHaveProp('accessibilityRole', 'radiogroup');
    expect(screen.getAllByRole('radio')).toHaveLength(4);
    expect(screen.getByRole('radio', { name: 'Tots' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Actius' })).not.toBeChecked();
  });

  it.each([
    ['Actius', 'active'],
    ['Suspesos', 'suspended'],
    ['Bloquejats', 'banned'],
  ] as const)(
    'filters by state when «%s» is chosen (status %s), without waiting',
    async (label, status) => {
      await renderScreen();
      await screen.findByTestId('users-table');

      await fireEvent.press(screen.getByRole('radio', { name: label }));

      await waitFor(() => expect(lastFilters().status).toBe(status));
      expect(screen.getByRole('radio', { name: label })).toBeChecked();
      expect(screen.getByRole('radio', { name: 'Tots' })).not.toBeChecked();
    },
  );

  it('goes back to every state with «Tots»', async () => {
    await renderScreen();
    await screen.findByTestId('users-table');
    await fireEvent.press(screen.getByRole('radio', { name: 'Suspesos' }));
    await waitFor(() => expect(lastFilters().status).toBe('suspended'));

    await fireEvent.press(screen.getByRole('radio', { name: 'Tots' }));

    await waitFor(() => expect(lastFilters().status).toBeUndefined());
  });

  it('combines the search and the state in the same request', async () => {
    await renderScreen();
    await screen.findByTestId('users-table');

    await fireEvent.press(screen.getByRole('radio', { name: 'Suspesos' }));
    await fireEvent.changeText(screen.getByLabelText('Cerca usuaris'), 'pol');

    await waitFor(() => expect(lastFilters()).toMatchObject({ q: 'pol', status: 'suspended' }));
  });
});

describe('UsersScreen: load more (TG-78 TG-691)', () => {
  const FIRST = [ANA, NONAME];
  const SECOND = [SUSPENDED, BANNED];

  it("has no «Carrega'n més» when there is no next page", async () => {
    api.mockResolvedValue(makeAdminUserPage(FIRST, null));

    await renderScreen();
    await screen.findByTestId('users-table');

    expect(screen.queryByRole('button', { name: "Carrega'n més" })).toBeNull();
  });

  it('asks for the next page with the cursor and adds its users to the list', async () => {
    api
      .mockResolvedValueOnce(makeAdminUserPage(FIRST, 'cursor-2'))
      .mockResolvedValue(makeAdminUserPage(SECOND, null));
    await renderScreen();
    await screen.findByTestId('users-table');
    expect(screen.queryByText('Pol Vidal')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: "Carrega'n més" }));

    expect(await screen.findByText('Pol Vidal')).toBeOnTheScreen();
    expect(cursorOf(1)).toBe('cursor-2');
    // The first page stays, and with no more pages the button goes away.
    expect(screen.getByText('Ana Pérez')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: "Carrega'n més" })).toBeNull();
  });

  it('keeps the filters of the list when it asks for the next page', async () => {
    api
      .mockResolvedValueOnce(makeAdminUserPage(FIRST, 'cursor-2'))
      .mockResolvedValue(makeAdminUserPage(SECOND, null));
    await renderScreen();
    await screen.findByTestId('users-table');
    // The filter changes the list: its first page has a next one too.
    api.mockResolvedValueOnce(makeAdminUserPage(FIRST, 'cursor-s2'));
    await fireEvent.press(screen.getByRole('radio', { name: 'Actius' }));
    await waitFor(() => expect(lastFilters().status).toBe('active'));
    await screen.findByRole('button', { name: "Carrega'n més" });

    await fireEvent.press(screen.getByRole('button', { name: "Carrega'n més" }));

    await waitFor(() => expect(cursorOf(api.mock.calls.length - 1)).toBe('cursor-s2'));
    expect(lastFilters().status).toBe('active');
  });

  it('disables the button while the next page loads, so it cannot be pressed twice', async () => {
    api
      .mockResolvedValueOnce(makeAdminUserPage(FIRST, 'cursor-2'))
      .mockReturnValue(new Promise(() => {}));
    await renderScreen();
    await screen.findByTestId('users-table');

    await fireEvent.press(screen.getByRole('button', { name: "Carrega'n més" }));

    await waitFor(() =>
      expect(screen.getByRole('button', { name: "Carrega'n més" })).toBeDisabled(),
    );
    await fireEvent.press(screen.getByRole('button', { name: "Carrega'n més" }));
    expect(api).toHaveBeenCalledTimes(2);
  });
});

describe('UsersScreen: count announced to screen readers (TG-78 TG-691)', () => {
  it('has a polite live region that is already there while it loads, empty', async () => {
    api.mockReturnValue(new Promise(() => {}));

    await renderScreen();

    const region = screen.getByTestId('users-count');
    expect(region).toHaveProp('accessibilityLiveRegion', 'polite');
    expect(region).toHaveProp('aria-live', 'polite');
    expect(region).toHaveTextContent(/^$/);
  });

  it('announces how many users there are, in plural', async () => {
    api.mockResolvedValue(makeAdminUserPage(FOUR));

    await renderScreen();

    await waitFor(() => expect(screen.getByTestId('users-count')).toHaveTextContent('4 usuaris'));
  });

  it('uses the singular for one user', async () => {
    api.mockResolvedValue(makeAdminUserPage([ANA]));

    await renderScreen();

    await waitFor(() => expect(screen.getByTestId('users-count')).toHaveTextContent('1 usuari'));
    expect(screen.getByTestId('users-count')).not.toHaveTextContent('1 usuaris');
  });

  it('counts the users of every page loaded', async () => {
    api
      .mockResolvedValueOnce(makeAdminUserPage([ANA, NONAME], 'cursor-2'))
      .mockResolvedValue(makeAdminUserPage([SUSPENDED], null));
    await renderScreen();
    await waitFor(() => expect(screen.getByTestId('users-count')).toHaveTextContent('2 usuaris'));

    await fireEvent.press(screen.getByRole('button', { name: "Carrega'n més" }));

    await waitFor(() => expect(screen.getByTestId('users-count')).toHaveTextContent('3 usuaris'));
  });
});

describe('UsersScreen: table from tablet width (TG-78 TG-691)', () => {
  beforeEach(() => {
    api.mockResolvedValue(makeAdminUserPage(FOUR));
  });

  it("is a table named «Llista d'usuaris» with the five column headers", async () => {
    await renderScreen();

    const table = await screen.findByTestId('users-table');
    expect(table).toHaveProp('role', 'table');
    expect(table.props['aria-label'] ?? table.props.accessibilityLabel).toBe("Llista d'usuaris");
    for (const name of ['Nom', 'Correu', 'Rol', 'Estat', 'Membre des de']) {
      expect(screen.getByRole('columnheader', { name })).toBeOnTheScreen();
    }
    expect(screen.getAllByRole('columnheader')).toHaveLength(5);
  });

  it('switches to the table exactly at breakpoints.tablet', async () => {
    mockWidth = breakpoints.tablet;

    await renderScreen();

    expect(await screen.findByTestId('users-table')).toBeOnTheScreen();
    expect(screen.queryByTestId('users-cards')).toBeNull();
  });

  it('has a row per user, each with five cells', async () => {
    await renderScreen();
    await screen.findByTestId('users-table');

    for (const user of FOUR) {
      const row = screen.getByTestId(`user-row-${user.id}`);
      expect(row).toHaveProp('role', 'row');
      expect(within(row).getAllByTestId('user-cell')).toHaveLength(5);
      for (const cell of within(row).getAllByTestId('user-cell')) {
        expect(cell).toHaveProp('role', 'cell');
      }
    }
    expect(screen.getAllByTestId(/^user-row-/)).toHaveLength(4);
  });

  it('shows the name, the email, the role, the state and the date of each user in its row', async () => {
    await renderScreen();
    await screen.findByTestId('users-table');

    const row = screen.getByTestId(`user-row-${ANA.id}`);
    expect(within(row).getByText('Ana Pérez')).toBeOnTheScreen();
    expect(within(row).getByText('ana@example.test')).toBeOnTheScreen();
    expect(within(row).getByText('Administrador')).toBeOnTheScreen();
    expect(within(row).getByText('Actiu')).toBeOnTheScreen();
    expect(within(row).getByText(/5 de març d(e|el) 2026/)).toBeOnTheScreen();
  });

  it('shows the picture of a user who has one and the initials of one who has not', async () => {
    await renderScreen();
    await screen.findByTestId('users-table');

    const withPicture = screen.getByTestId(`user-row-${ANA.id}`);
    expect(
      within(withPicture).getByTestId('user-avatar-image', { includeHiddenElements: true }),
    ).toBeOnTheScreen();
    const without = screen.getByTestId(`user-row-${SUSPENDED.id}`);
    expect(within(without).getByText('PV', { includeHiddenElements: true })).toBeOnTheScreen();
  });

  it('writes «Sense nom» for an account without a name, with the initial of the email', async () => {
    await renderScreen();
    await screen.findByTestId('users-table');

    const row = screen.getByTestId(`user-row-${NONAME.id}`);
    expect(within(row).getByText('Sense nom')).toBeOnTheScreen();
    expect(within(row).getByText('Moderador')).toBeOnTheScreen();
    expect(within(row).getByText('M', { includeHiddenElements: true })).toBeOnTheScreen();
  });

  it('shows the state with text, for a suspended and a blocked account too', async () => {
    await renderScreen();
    await screen.findByTestId('users-table');

    expect(
      within(screen.getByTestId(`user-row-${SUSPENDED.id}`)).getByText('Suspès'),
    ).toBeOnTheScreen();
    expect(
      within(screen.getByTestId(`user-row-${BANNED.id}`)).getByText('Bloquejat'),
    ).toBeOnTheScreen();
  });

  it('shows the detail of the suspension in the row of a suspended account only', async () => {
    await renderScreen();
    await screen.findByTestId('users-table');

    const row = screen.getByTestId(`user-row-${SUSPENDED.id}`);
    expect(within(row).getByText(/Missatges repetits al xat/)).toBeOnTheScreen();
    expect(within(row).getByText(/per Marta Admin/)).toBeOnTheScreen();
    expect(
      within(screen.getByTestId(`user-row-${ANA.id}`)).queryByText(/Missatges repetits/),
    ).toBeNull();
  });

  it('keeps one row of a suspended account with no suspension data from breaking the list', async () => {
    api.mockResolvedValue(
      makeAdminUserPage([makeAdminUser(7, { status: 'suspended', suspension: null })]),
    );

    await renderScreen();

    const row = await screen.findByTestId(`user-row-${makeAdminUser(7).id}`);
    expect(within(row).getByText('Suspès')).toBeOnTheScreen();
  });

  it('draws what renderActions gives in each row, for that user', async () => {
    const renderActions = jest.fn((user: AdminUser) => <Text>{`Accions de ${user.email}`}</Text>);

    await renderScreen({ renderActions });
    await screen.findByTestId('users-table');

    for (const user of FOUR) {
      expect(
        within(screen.getByTestId(`user-row-${user.id}`)).getByText(`Accions de ${user.email}`),
      ).toBeOnTheScreen();
    }
    expect(renderActions).toHaveBeenCalledWith(
      expect.objectContaining({ id: ANA.id }),
      expect.objectContaining({ announce: expect.any(Function), focusTitle: expect.any(Function) }),
    );
  });
});

describe('UsersScreen: cards under tablet width (TG-78 TG-691)', () => {
  beforeEach(() => {
    mockWidth = breakpoints.tablet - 1;
    api.mockResolvedValue(makeAdminUserPage(FOUR));
  });

  it('is a list of cards, not a table, one pixel under breakpoints.tablet', async () => {
    await renderScreen();

    const cards = await screen.findByTestId('users-cards');
    expect(cards).toHaveProp('role', 'list');
    expect(cards.props['aria-label'] ?? cards.props.accessibilityLabel).toBe("Llista d'usuaris");
    expect(screen.queryByTestId('users-table')).toBeNull();
    expect(screen.queryAllByRole('columnheader')).toHaveLength(0);
    expect(screen.getAllByTestId(/^user-card-/)).toHaveLength(4);
    expect(screen.getByTestId(`user-card-${ANA.id}`)).toHaveProp('role', 'listitem');
  });

  it('shows the same data as the table in each card', async () => {
    await renderScreen();
    await screen.findByTestId('users-cards');

    const card = screen.getByTestId(`user-card-${ANA.id}`);
    expect(within(card).getByText('Ana Pérez')).toBeOnTheScreen();
    expect(within(card).getByText('ana@example.test')).toBeOnTheScreen();
    expect(within(card).getByText('Administrador')).toBeOnTheScreen();
    expect(within(card).getByText('Actiu')).toBeOnTheScreen();
    expect(within(card).getByText(/5 de març d(e|el) 2026/)).toBeOnTheScreen();
    expect(
      within(card).getByTestId('user-avatar-image', { includeHiddenElements: true }),
    ).toBeOnTheScreen();
  });

  it('shows the detail of the suspension and «Sense nom» in the cards', async () => {
    await renderScreen();
    await screen.findByTestId('users-cards');

    expect(
      within(screen.getByTestId(`user-card-${SUSPENDED.id}`)).getByText(
        /Missatges repetits al xat/,
      ),
    ).toBeOnTheScreen();
    expect(
      within(screen.getByTestId(`user-card-${NONAME.id}`)).getByText('Sense nom'),
    ).toBeOnTheScreen();
  });

  it('draws what renderActions gives in each card, for that user', async () => {
    await renderScreen({ renderActions: (user) => <Text>{`Accions de ${user.email}`}</Text> });
    await screen.findByTestId('users-cards');

    expect(
      within(screen.getByTestId(`user-card-${BANNED.id}`)).getByText('Accions de eva@example.test'),
    ).toBeOnTheScreen();
  });

  it('has no horizontal scroll at 360 px (the cards stack, nothing is wider than the screen)', async () => {
    mockWidth = breakpoints.phoneSmall;

    await renderScreen();
    await screen.findByTestId('users-cards');

    expect(horizontalScrolls(screen.toJSON())).toBe(0);
  });

  it('loads more from the cards too', async () => {
    api
      .mockReset()
      .mockResolvedValueOnce(makeAdminUserPage([ANA], 'cursor-2'))
      .mockResolvedValue(makeAdminUserPage([SUSPENDED], null));
    await renderScreen();
    await screen.findByTestId('users-cards');

    await fireEvent.press(screen.getByRole('button', { name: "Carrega'n més" }));

    expect(await screen.findByTestId(`user-card-${SUSPENDED.id}`)).toBeOnTheScreen();
  });
});

describe('UsersScreen: no landmarks of its own (TG-78 TG-691)', () => {
  it('leaves the main region and the banner to AdminShell', async () => {
    api.mockResolvedValue(makeAdminUserPage(FOUR));

    await renderScreen();
    await screen.findByTestId('users-table');

    expect(screen.queryByRole('main')).toBeNull();
    expect(screen.queryByRole('banner')).toBeNull();
  });
});

describe('UsersScreen: in Spanish and English (TG-78 TG-691)', () => {
  beforeEach(() => {
    api.mockResolvedValue(makeAdminUserPage(FOUR));
  });

  it('speaks Spanish', async () => {
    await i18n.changeLanguage('es');

    await renderScreen();
    await screen.findByTestId('users-table');

    expect(screen.getByRole('header', { name: 'Usuarios' })).toBeOnTheScreen();
    expect(screen.getByLabelText('Buscar usuarios')).toBeOnTheScreen();
    expect(
      within(screen.getByTestId(`user-row-${SUSPENDED.id}`)).getByText('Suspendido'),
    ).toBeOnTheScreen();
  });

  it('speaks English', async () => {
    await i18n.changeLanguage('en');

    await renderScreen();
    await screen.findByTestId('users-table');

    expect(screen.getByRole('header', { name: 'Users' })).toBeOnTheScreen();
    expect(screen.getByLabelText('Search users')).toBeOnTheScreen();
    expect(
      within(screen.getByTestId(`user-row-${SUSPENDED.id}`)).getByText('Suspended'),
    ).toBeOnTheScreen();
  });
});

describe('UsersScreen: error amb la llista ja carregada (TG-78 criteri 12, TG-694)', () => {
  const FIRST = [ANA, NONAME];
  const network = new AppError({ kind: 'network', code: 'NETWORK_ERROR', retryable: true });
  const forbidden = new AppError({
    kind: 'http',
    code: 'FORBIDDEN',
    status: 403,
    retryable: false,
  });

  it("shows an alert under the list, and keeps the list, when «Carrega'n més» fails", async () => {
    api.mockResolvedValueOnce(makeAdminUserPage(FIRST, 'cursor-2')).mockRejectedValue(network);
    await renderScreen();
    await screen.findByTestId('users-table');

    await fireEvent.press(screen.getByRole('button', { name: "Carrega'n més" }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(i18n.t('errors.NETWORK_ERROR'));
    expect(screen.getByText('Ana Pérez')).toBeOnTheScreen();
    expect(screen.getByTestId('users-table')).toBeOnTheScreen();
  });

  it('offers «Torna-ho a provar» for a retryable error, and it asks for the same page again', async () => {
    api
      .mockResolvedValueOnce(makeAdminUserPage(FIRST, 'cursor-2'))
      .mockRejectedValueOnce(network)
      .mockRejectedValueOnce(network)
      .mockResolvedValue(makeAdminUserPage([SUSPENDED], null));
    await renderScreen();
    await screen.findByTestId('users-table');
    await fireEvent.press(screen.getByRole('button', { name: "Carrega'n més" }));
    await screen.findByRole('alert');

    await fireEvent.press(screen.getByRole('button', { name: 'Torna-ho a provar' }));

    expect(await screen.findByText('Pol Vidal')).toBeOnTheScreen();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('Ana Pérez')).toBeOnTheScreen();
  });

  it('offers no retry when the error of the next page will not be fixed by retrying', async () => {
    api.mockResolvedValueOnce(makeAdminUserPage(FIRST, 'cursor-2')).mockRejectedValue(forbidden);
    await renderScreen();
    await screen.findByTestId('users-table');

    await fireEvent.press(screen.getByRole('button', { name: "Carrega'n més" }));

    expect(await screen.findByRole('alert')).toHaveTextContent(i18n.t('errors.FORBIDDEN'));
    expect(screen.queryByRole('button', { name: 'Torna-ho a provar' })).toBeNull();
    expect(screen.getByText('Ana Pérez')).toBeOnTheScreen();
  });

  it('shows an alert under the list, and keeps the list, when a refetch fails', async () => {
    api.mockResolvedValueOnce(makeAdminUserPage(FIRST, null)).mockRejectedValue(network);
    await renderScreen();
    await screen.findByTestId('users-table');

    await act(async () => {
      await client.invalidateQueries();
    });

    expect(await screen.findByRole('alert')).toHaveTextContent(i18n.t('errors.NETWORK_ERROR'));
    expect(screen.getByText('Ana Pérez')).toBeOnTheScreen();
  });
});
