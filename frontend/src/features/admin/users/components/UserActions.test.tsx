import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { AccessibilityInfo, StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { makeAdminUser, makeAdminUserPage } from '../../../../../__mocks__/adminUsers';
import { AppError } from '../../../../shared/errors';
import i18n from '../../../../shared/i18n';
import { touch } from '../../../../shared/theme';
import * as adminUsersApi from '../../api/adminUsers';
import type { AdminUser } from '../../api/adminUsers';

// TG-78 criteris 13 i 14: suspendre i reactivar des de la fila (tasca 7).

// The administrator of the session.
let mockMe: { id: string; role: 'admin' } | undefined;
jest.mock('../../../auth/hooks/useCurrentUser', () => ({
  useCurrentUser: () => ({ data: mockMe }),
}));

// The width of the window decides between the table and the cards.
let mockWidth = 1280;
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: mockWidth, height: 800, scale: 1, fontScale: 1 }),
}));

// On the web (react-native-web) `findNodeHandle` always throws: the tests «on the web» turn it on.
let mockWeb = false;
jest.mock('react-native/Libraries/ReactNative/RendererProxy', () => {
  const actual = jest.requireActual('react-native/Libraries/ReactNative/RendererProxy');
  return {
    ...actual,
    findNodeHandle: (component: unknown) => {
      if (mockWeb) throw new Error('findNodeHandle is not supported on web.');
      return actual.findNodeHandle(component);
    },
  };
});

// Imported inside each test so a missing module fails that test (red), not the whole file.
/* eslint-disable @typescript-eslint/no-require-imports */
const loadScreen = (): typeof import('./UsersScreen') => require('./UsersScreen');
const loadActions = (): typeof import('./UserActions') => require('./UserActions');
/* eslint-enable @typescript-eslint/no-require-imports */

const ME = makeAdminUser(1, { role: 'admin', display_name: 'Ana Pérez' });
const OTHER_ADMIN = makeAdminUser(2, { role: 'admin', display_name: 'Bruno Admin' });
const TARGET = makeAdminUser(3, { display_name: 'Pol Vidal' });
const MODERATOR = makeAdminUser(4, { role: 'moderator', display_name: 'Marta Mod' });
const NAME_AT_LIMIT = '123456789012345678901234';
const NAME_OVER_LIMIT = `${NAME_AT_LIMIT}5`;
const TARGET_AT_LIMIT = makeAdminUser(7, { display_name: NAME_AT_LIMIT });
const TARGET_OVER_LIMIT = makeAdminUser(8, { display_name: NAME_OVER_LIMIT });
const SUSPENDED = makeAdminUser(5, {
  display_name: 'Eva Soler',
  status: 'suspended',
  suspension: {
    reason: 'Missatges repetits',
    at: '2026-11-20T08:30:00Z',
    by: ME.id,
    by_display_name: 'Ana Pérez',
  },
});
const BANNED = makeAdminUser(6, { display_name: 'Joan Bloquejat', status: 'banned' });
const ALL = [
  ME,
  OTHER_ADMIN,
  TARGET,
  MODERATOR,
  SUSPENDED,
  BANNED,
  TARGET_AT_LIMIT,
  TARGET_OVER_LIMIT,
];

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 1280, height: 800 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

let client: QueryClient;
let server: AdminUser[];
let suspend: jest.SpyInstance;
let reactivate: jest.SpyInstance;
let sendEvent: jest.SpyInstance;
const nativeSendAccessibilityEvent = AccessibilityInfo.sendAccessibilityEvent;

const apiError = (code: string, status = 409) =>
  new AppError({ kind: 'http', code, status, retryable: false });

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** A server that remembers the changes, so the refetch after an action tells the truth. */
function fakeServer() {
  server = ALL.map((user) => ({ ...user }));
  jest
    .spyOn(adminUsersApi, 'listAdminUsers')
    .mockImplementation(async (filters) =>
      makeAdminUserPage(
        server
          .filter((user) => !filters.status || user.status === filters.status)
          .map((user) => ({ ...user })),
      ),
    );
  suspend = jest.spyOn(adminUsersApi, 'suspendUser').mockImplementation(async (userId, reason) => {
    const user = server.find((u) => u.id === userId)!;
    Object.assign(user, {
      status: 'suspended',
      suspension: { reason, at: '2026-12-02T10:00:00Z', by: ME.id, by_display_name: 'Ana Pérez' },
    });
    return { ...user };
  });
  reactivate = jest.spyOn(adminUsersApi, 'reactivateUser').mockImplementation(async (userId) => {
    const user = server.find((u) => u.id === userId)!;
    Object.assign(user, { status: 'active', suspension: null });
    return { ...user };
  });
}

beforeEach(() => {
  mockWidth = 1280;
  mockMe = { id: ME.id, role: 'admin' };
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, retryDelay: 0 }, mutations: { retry: false } },
  });
  fakeServer();
  sendEvent = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation();
});

afterEach(async () => {
  mockWeb = false;
  client.clear();
  jest.restoreAllMocks();
  await i18n.changeLanguage('ca');
});

async function renderPage() {
  const { UsersScreen } = loadScreen();
  const { UserActions } = loadActions();
  const view = await render(
    <QueryClientProvider client={client}>
      <SafeAreaProvider initialMetrics={SAFE_AREA}>
        <UsersScreen
          renderActions={(user, screenActions) => <UserActions user={user} {...screenActions} />}
        />
      </SafeAreaProvider>
    </QueryClientProvider>,
  );
  await screen.findByTestId(mockWidth >= 768 ? 'users-table' : 'users-cards');
  return view;
}

async function renderActions(user: AdminUser) {
  const { UserActions } = loadActions();
  await render(
    <QueryClientProvider client={client}>
      <SafeAreaProvider initialMetrics={SAFE_AREA}>
        <UserActions user={user} announce={jest.fn()} alert={jest.fn()} focusTitle={jest.fn()} />
      </SafeAreaProvider>
    </QueryClientProvider>,
  );
}

const rowOf = (user: AdminUser) =>
  screen.getByTestId(mockWidth >= 768 ? `user-row-${user.id}` : `user-card-${user.id}`);
const actionName = (user: AdminUser, action: string) =>
  `${action} ${user.display_name?.trim() || 'Sense nom'}`;
const buttonIn = (user: AdminUser, name: string) =>
  within(rowOf(user)).getByRole('button', { name: actionName(user, name) });
const queryButtonIn = (user: AdminUser, name: string) =>
  within(rowOf(user)).queryByRole('button', { name: actionName(user, name) });

async function press(element: Parameters<typeof fireEvent.press>[0]) {
  await fireEvent.press(element);
}

/** Opens the dialog of «Suspèn» for `user`. */
async function openSuspend(user: AdminUser = TARGET) {
  await renderPage();
  await press(buttonIn(user, 'Suspèn'));
}

const reasonField = () => screen.getByLabelText('Motiu de la suspensió');

/** Types the reason and goes on to the confirmation step. */
async function fillReasonAndContinue(reason: string) {
  await fireEvent.changeText(reasonField(), reason);
  await press(screen.getByRole('button', { name: 'Continua' }));
}

describe('UserActions: qui pot què (TG-78 criteri 13)', () => {
  it('names the action together with the account holder', async () => {
    await renderPage();

    expect(buttonIn(TARGET, 'Suspèn')).toHaveAccessibleName('Suspèn Pol Vidal');
    expect(buttonIn(SUSPENDED, 'Reactiva')).toHaveAccessibleName('Reactiva Eva Soler');
  });

  it('keeps a 24-character account name in the accessible name', async () => {
    await renderActions(TARGET_AT_LIMIT);

    expect(screen.getByRole('button', { name: `Suspèn ${NAME_AT_LIMIT}` })).toBeOnTheScreen();
  });

  it('uses a short accessible name when the account name exceeds 24 characters', async () => {
    await renderActions(TARGET_OVER_LIMIT);

    const button = screen.getByRole('button', { name: 'Suspèn usuari' });
    expect(button).toHaveAccessibleName('Suspèn usuari');
    expect(button).toHaveTextContent('Suspèn');
  });

  it('offers «Suspèn» on an active account of a user and a moderator', async () => {
    await renderPage();

    expect(buttonIn(TARGET, 'Suspèn')).toBeEnabled();
    expect(buttonIn(MODERATOR, 'Suspèn')).toBeEnabled();
    expect(queryButtonIn(TARGET, 'Reactiva')).toBeNull();
  });

  it('offers «Reactiva», and not «Suspèn», on a suspended account', async () => {
    await renderPage();

    expect(buttonIn(SUSPENDED, 'Reactiva')).toBeEnabled();
    expect(queryButtonIn(SUSPENDED, 'Suspèn')).toBeNull();
  });

  it('offers no action on a banned account', async () => {
    await renderPage();

    expect(queryButtonIn(BANNED, 'Suspèn')).toBeNull();
    expect(queryButtonIn(BANNED, 'Reactiva')).toBeNull();
  });

  it('disables «Suspèn» on the row of the administrator themself and explains why', async () => {
    await renderPage();

    expect(buttonIn(ME, 'Suspèn')).toBeDisabled();
    expect(within(rowOf(ME)).getByText('No et pots suspendre a tu mateix.')).toBeOnTheScreen();
    expect(buttonIn(ME, 'Suspèn').props.accessibilityHint).toBe(
      'No et pots suspendre a tu mateix.',
    );
  });

  it('disables «Suspèn» on the row of another administrator and explains why', async () => {
    await renderPage();

    expect(buttonIn(OTHER_ADMIN, 'Suspèn')).toBeDisabled();
    expect(
      within(rowOf(OTHER_ADMIN)).getByText('No es pot suspendre un altre administrador.'),
    ).toBeOnTheScreen();
    expect(buttonIn(OTHER_ADMIN, 'Suspèn').props.accessibilityHint).toBe(
      'No es pot suspendre un altre administrador.',
    );
  });

  it('does not open any dialog when a disabled «Suspèn» is pressed', async () => {
    await renderPage();

    await press(buttonIn(OTHER_ADMIN, 'Suspèn'));

    expect(screen.queryByTestId('suspend-dialog')).toBeNull();
    expect(suspend).not.toHaveBeenCalled();
  });

  it('gives the same actions on the cards of a narrow screen', async () => {
    mockWidth = 360;
    await renderPage();

    expect(buttonIn(TARGET, 'Suspèn')).toBeEnabled();
    expect(buttonIn(ME, 'Suspèn')).toBeDisabled();
    expect(buttonIn(SUSPENDED, 'Reactiva')).toBeEnabled();
  });
});

describe('UserActions: diàleg de suspensió (TG-78 criteri 13)', () => {
  it('opens a dialog about that account with an empty reason and a counter at 0/500', async () => {
    await openSuspend();

    expect(screen.getByTestId('suspend-dialog')).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Suspèn el compte' })).toBeOnTheScreen();
    expect(within(screen.getByTestId('suspend-dialog')).getByText(/Pol Vidal/)).toBeOnTheScreen();
    expect(reasonField().props.value ?? '').toBe('');
    expect(screen.getByText('0/500')).toBeOnTheScreen();
    expect(suspend).not.toHaveBeenCalled();
  });

  it('updates the counter as the reason is typed', async () => {
    await openSuspend();

    await fireEvent.changeText(reasonField(), 'Insults al xat');

    expect(screen.getByText('14/500')).toBeOnTheScreen();
  });

  it('shows an error on the field, and does not go on, when the reason is empty', async () => {
    await openSuspend();

    await press(screen.getByRole('button', { name: 'Continua' }));

    expect(screen.getByRole('alert')).toHaveTextContent('Escriu el motiu de la suspensió.');
    expect(screen.queryByRole('header', { name: 'Vols suspendre aquest compte?' })).toBeNull();
    expect(suspend).not.toHaveBeenCalled();
  });

  it('treats a reason of only blanks as empty', async () => {
    await openSuspend();

    await fillReasonAndContinue('    ');

    expect(screen.getByRole('alert')).toHaveTextContent('Escriu el motiu de la suspensió.');
    expect(suspend).not.toHaveBeenCalled();
  });

  it('shows an error on the field when the reason has more than 500 characters', async () => {
    await openSuspend();

    await fillReasonAndContinue('a'.repeat(501));

    expect(screen.getByText('501/500')).toBeOnTheScreen();
    expect(screen.getByRole('alert')).toHaveTextContent('El motiu no pot passar de 500 caràcters.');
    expect(screen.queryByRole('header', { name: 'Vols suspendre aquest compte?' })).toBeNull();
  });

  it('accepts a reason of exactly 500 characters', async () => {
    await openSuspend();

    await fillReasonAndContinue('a'.repeat(500));

    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('header', { name: 'Vols suspendre aquest compte?' })).toBeOnTheScreen();
  });

  it('clears the error of the field once the reason is fixed', async () => {
    await openSuspend();
    await press(screen.getByRole('button', { name: 'Continua' }));
    expect(screen.getByRole('alert')).toBeOnTheScreen();

    await fireEvent.changeText(reasonField(), 'Insults');

    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('asks for a confirmation after the reason, and does not call the API yet', async () => {
    await openSuspend();

    await fillReasonAndContinue('Insults al xat');

    expect(screen.getByRole('header', { name: 'Vols suspendre aquest compte?' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Suspèn el compte' })).toBeOnTheScreen();
    expect(suspend).not.toHaveBeenCalled();
  });

  it('goes on to the confirmation with the keyboard (submit of the field)', async () => {
    await openSuspend();
    await fireEvent.changeText(reasonField(), 'Insults al xat');

    await fireEvent(reasonField(), 'submitEditing');

    expect(screen.getByRole('header', { name: 'Vols suspendre aquest compte?' })).toBeOnTheScreen();
  });

  it('goes back from the confirmation to the reason, keeping what was typed', async () => {
    await openSuspend();
    await fillReasonAndContinue('Insults al xat');

    await press(screen.getByRole('button', { name: 'Enrere' }));

    expect(reasonField().props.value).toBe('Insults al xat');
    expect(suspend).not.toHaveBeenCalled();
  });

  it('calls the suspension with the id and the reason trimmed of blanks once confirmed', async () => {
    await openSuspend();
    await fillReasonAndContinue('   Insults al xat  \n');

    await press(screen.getByRole('button', { name: 'Suspèn el compte' }));

    await waitFor(() => expect(suspend).toHaveBeenCalledTimes(1));
    expect(suspend).toHaveBeenCalledWith(TARGET.id, 'Insults al xat');
  });

  it('closes the dialog when the suspension is confirmed', async () => {
    await openSuspend();
    await fillReasonAndContinue('Insults al xat');

    await press(screen.getByRole('button', { name: 'Suspèn el compte' }));

    await waitFor(() => expect(screen.queryByTestId('suspend-dialog')).toBeNull());
  });

  it('cancels from the first step without calling the API', async () => {
    await openSuspend();

    await press(screen.getByRole('button', { name: 'Cancel·la' }));

    expect(screen.queryByTestId('suspend-dialog')).toBeNull();
    expect(suspend).not.toHaveBeenCalled();
  });

  it('cancels from the confirmation without calling the API', async () => {
    await openSuspend();
    await fillReasonAndContinue('Insults al xat');

    await press(screen.getByRole('button', { name: 'Cancel·la' }));

    expect(screen.queryByTestId('suspend-dialog')).toBeNull();
    expect(suspend).not.toHaveBeenCalled();
  });

  it('starts empty the next time it is opened (the reason of a cancelled dialog is not kept)', async () => {
    await openSuspend();
    await fireEvent.changeText(reasonField(), 'Insults al xat');
    await press(screen.getByRole('button', { name: 'Cancel·la' }));

    await press(buttonIn(TARGET, 'Suspèn'));

    expect(reasonField().props.value ?? '').toBe('');
    expect(screen.getByText('0/500')).toBeOnTheScreen();
  });
});

describe('UserActions: diàleg de reactivació (TG-78 criteri 13)', () => {
  it('asks for a confirmation before calling the reactivation', async () => {
    await renderPage();

    await press(buttonIn(SUSPENDED, 'Reactiva'));

    expect(screen.getByRole('header', { name: 'Vols reactivar aquest compte?' })).toBeOnTheScreen();
    expect(within(screen.getByTestId('confirm-dialog')).getByText(/Eva Soler/)).toBeOnTheScreen();
    expect(reactivate).not.toHaveBeenCalled();
  });

  it('calls the reactivation with the id once confirmed', async () => {
    await renderPage();
    await press(buttonIn(SUSPENDED, 'Reactiva'));

    await press(
      within(screen.getByTestId('confirm-dialog')).getByRole('button', { name: 'Reactiva' }),
    );

    await waitFor(() => expect(reactivate).toHaveBeenCalledTimes(1));
    expect(reactivate).toHaveBeenCalledWith(SUSPENDED.id);
  });

  it('does not call the API when the person cancels', async () => {
    await renderPage();
    await press(buttonIn(SUSPENDED, 'Reactiva'));

    await press(screen.getByRole('button', { name: 'Cancel·la' }));

    expect(screen.queryByTestId('confirm-dialog')).toBeNull();
    expect(reactivate).not.toHaveBeenCalled();
  });
});

describe('UserActions: fila optimista, error i anuncis (TG-78 criteri 13)', () => {
  it('shows the account as suspended at once, before the API answers', async () => {
    const pending = deferred<AdminUser>();
    suspend.mockReturnValue(pending.promise);
    await openSuspend();
    await fillReasonAndContinue('Insults al xat');

    await press(screen.getByRole('button', { name: 'Suspèn el compte' }));

    await waitFor(() => expect(within(rowOf(TARGET)).getByText('Suspès')).toBeOnTheScreen());
    expect(within(rowOf(TARGET)).getByText(/Insults al xat/)).toBeOnTheScreen();
    expect(queryButtonIn(TARGET, 'Suspèn')).toBeNull();
    expect(buttonIn(TARGET, 'Reactiva')).toBeOnTheScreen();
    await act(async () => pending.resolve({ ...TARGET, status: 'suspended' }));
  });

  it('shows the account as active at once when it is reactivated, before the API answers', async () => {
    const pending = deferred<AdminUser>();
    reactivate.mockReturnValue(pending.promise);
    await renderPage();
    await press(buttonIn(SUSPENDED, 'Reactiva'));

    await press(
      within(screen.getByTestId('confirm-dialog')).getByRole('button', { name: 'Reactiva' }),
    );

    await waitFor(() => expect(within(rowOf(SUSPENDED)).getByText('Actiu')).toBeOnTheScreen());
    expect(queryButtonIn(SUSPENDED, 'Reactiva')).toBeNull();
    expect(buttonIn(SUSPENDED, 'Suspèn')).toBeOnTheScreen();
    await act(async () => pending.resolve({ ...SUSPENDED, status: 'active', suspension: null }));
  });

  it('announces the success of a suspension in a polite live region', async () => {
    await openSuspend();
    await fillReasonAndContinue('Insults al xat');

    await press(screen.getByRole('button', { name: 'Suspèn el compte' }));

    const feedback = screen.getByTestId('users-feedback');
    await waitFor(() => expect(feedback).toHaveTextContent("S'ha suspès el compte de Pol Vidal."));
    expect(feedback.props.accessibilityLiveRegion).toBe('polite');
  });

  it('announces the success of a reactivation in a polite live region', async () => {
    await renderPage();
    await press(buttonIn(SUSPENDED, 'Reactiva'));

    await press(
      within(screen.getByTestId('confirm-dialog')).getByRole('button', { name: 'Reactiva' }),
    );

    const feedback = screen.getByTestId('users-feedback');
    await waitFor(() =>
      expect(feedback).toHaveTextContent("S'ha reactivat el compte d'Eva Soler."),
    );
    expect(feedback.props.accessibilityLiveRegion).toBe('polite');
  });

  // Outside the rows (TG-78 criteri 14, review de la #231): a row can leave the list after the action.
  it('has the live region of the screen there from the start, empty, so it is announced when it fills', async () => {
    await renderPage();

    const feedback = screen.getByTestId('users-feedback');

    expect(feedback.props.accessibilityLiveRegion).toBe('polite');
    expect(feedback).toHaveTextContent('');
  });

  it.each([
    ['CANNOT_SUSPEND_SELF', 409, 'No pots suspendre el teu propi compte.'],
    ['CANNOT_SUSPEND_ADMIN', 409, "No es pot suspendre un compte d'administrador."],
    ['ACCOUNT_ALREADY_SUSPENDED', 409, 'Aquest compte ja està suspès.'],
    [
      'ACCOUNT_NOT_SUSPENDABLE',
      409,
      'Un compte bloquejat o eliminat no es pot suspendre ni reactivar.',
    ],
    ['USER_NOT_FOUND', 404, 'No hem trobat aquest usuari.'],
    ['INSUFFICIENT_ROLE', 403, 'El teu rol no permet fer aquesta acció.'],
  ])(
    'undoes the suspension and shows the text of %s when the API fails',
    async (code, status, text) => {
      suspend.mockRejectedValue(apiError(code, status));
      await openSuspend();
      await fillReasonAndContinue('Insults al xat');

      await press(screen.getByRole('button', { name: 'Suspèn el compte' }));

      await waitFor(() => expect(within(rowOf(TARGET)).getByText('Actiu')).toBeOnTheScreen());
      expect(buttonIn(TARGET, 'Suspèn')).toBeEnabled();
      expect(queryButtonIn(TARGET, 'Reactiva')).toBeNull();
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(text);
    },
  );

  // TG-78 criteri 13, 3a review: un 422 del motiu torna al camp, no a la regió de la pantalla.
  const reasonError = (code: string, fieldErrors?: AppError['fieldErrors']) =>
    new AppError({ kind: 'http', code, status: 422, fieldErrors, retryable: false });

  it.each([
    ['SUSPENSION_REASON_EMPTY', undefined, 'Escriu el motiu de la suspensió.'],
    ['SUSPENSION_REASON_TOO_LONG', undefined, 'El motiu no pot passar de 500 caràcters.'],
    [
      'VALIDATION_ERROR',
      [{ field: 'reason', message: 'Field required', type: 'missing' }],
      'El motiu no és vàlid.',
    ],
  ])(
    'reopens the dialog at the reason step with the text and the error on the field (%s)',
    async (code, fieldErrors, text) => {
      suspend.mockRejectedValue(reasonError(code, fieldErrors));
      await openSuspend();
      await fillReasonAndContinue('Insults al xat');

      await press(screen.getByRole('button', { name: 'Suspèn el compte' }));

      const dialog = await screen.findByTestId('suspend-dialog');
      expect(within(dialog).getByLabelText('Motiu de la suspensió')).toHaveDisplayValue(
        'Insults al xat',
      );
      expect(within(dialog).getByRole('alert')).toHaveTextContent(text);
      // The error is on the field, not in the region of the screen.
      expect(screen.getByTestId('users-error')).toHaveTextContent('');
      // The optimistic change is undone.
      expect(buttonIn(TARGET, 'Suspèn')).toBeEnabled();
    },
  );

  it('keeps the error of a 422 that is not about the reason on the screen', async () => {
    suspend.mockRejectedValue(
      reasonError('VALIDATION_ERROR', [{ field: 'user_id', message: 'Bad id', type: 'uuid' }]),
    );
    await openSuspend();
    await fillReasonAndContinue('Insults al xat');

    await press(screen.getByRole('button', { name: 'Suspèn el compte' }));

    await waitFor(() => expect(screen.getByTestId('users-error')).not.toHaveTextContent(/^$/));
    expect(screen.queryByTestId('suspend-dialog')).toBeNull();
  });

  it('undoes the reactivation and shows the error when the API fails', async () => {
    reactivate.mockRejectedValue(apiError('ACCOUNT_NOT_SUSPENDABLE'));
    await renderPage();
    await press(buttonIn(SUSPENDED, 'Reactiva'));

    await press(
      within(screen.getByTestId('confirm-dialog')).getByRole('button', { name: 'Reactiva' }),
    );

    await waitFor(() => expect(within(rowOf(SUSPENDED)).getByText('Suspès')).toBeOnTheScreen());
    expect(buttonIn(SUSPENDED, 'Reactiva')).toBeEnabled();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Un compte bloquejat o eliminat no es pot suspendre ni reactivar.',
    );
  });

  // Review de la #231: outside the rows, because after some errors the row leaves the list.
  it('shows the error in the assertive live region of the screen, not inside the row', async () => {
    suspend.mockRejectedValue(apiError('USER_NOT_FOUND', 404));
    await openSuspend();
    await fillReasonAndContinue('Insults al xat');

    await press(screen.getByRole('button', { name: 'Suspèn el compte' }));

    const region = screen.getByTestId('users-error');
    await waitFor(() => expect(region).toHaveTextContent('No hem trobat aquest usuari.'));
    expect(region.props.accessibilityLiveRegion).toBe('assertive');
    expect(within(region).getByRole('alert')).toBeOnTheScreen();
    expect(within(rowOf(TARGET)).queryByRole('alert')).toBeNull();
  });

  it('has the error region of the screen there from the start, empty', async () => {
    await renderPage();

    const region = screen.getByTestId('users-error');

    expect(region.props.accessibilityLiveRegion).toBe('assertive');
    expect(region).toHaveTextContent('');
  });

  it('does not show a success message when the API fails', async () => {
    suspend.mockRejectedValue(apiError('CANNOT_SUSPEND_ADMIN'));
    await openSuspend();
    await fillReasonAndContinue('Insults al xat');

    await press(screen.getByRole('button', { name: 'Suspèn el compte' }));

    await screen.findByRole('alert');
    expect(screen.getByTestId('users-feedback')).toHaveTextContent('');
  });

  it('clears the error of a previous attempt when a new action starts', async () => {
    suspend.mockRejectedValueOnce(apiError('USER_NOT_FOUND', 404));
    await openSuspend();
    await fillReasonAndContinue('Insults al xat');
    await press(screen.getByRole('button', { name: 'Suspèn el compte' }));
    await screen.findByRole('alert');

    await press(buttonIn(TARGET, 'Suspèn'));

    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('UserActions: accessibilitat (TG-78 criteri 14)', () => {
  it('announces the suspension dialog as a modal, so the screen behind is left alone', async () => {
    await openSuspend();

    expect(screen.getByTestId('suspend-dialog').props.accessibilityViewIsModal).toBe(true);
  });

  it('announces the reactivation dialog as a modal', async () => {
    await renderPage();

    await press(buttonIn(SUSPENDED, 'Reactiva'));

    expect(screen.getByTestId('confirm-dialog').props.accessibilityViewIsModal).toBe(true);
  });

  it('closes the suspension dialog with Escape or the back button, without calling the API', async () => {
    await openSuspend();
    await fireEvent.changeText(reasonField(), 'Insults al xat');

    await fireEvent(screen.getByTestId('suspend-dialog-modal'), 'requestClose');

    expect(screen.queryByTestId('suspend-dialog')).toBeNull();
    expect(suspend).not.toHaveBeenCalled();
  });

  it('closes the confirmation step with Escape too, without calling the API', async () => {
    await openSuspend();
    await fillReasonAndContinue('Insults al xat');

    await fireEvent(screen.getByTestId('suspend-dialog-modal'), 'requestClose');

    expect(screen.queryByTestId('suspend-dialog')).toBeNull();
    expect(suspend).not.toHaveBeenCalled();
  });

  it('closes the reactivation dialog with Escape or the back button, without calling the API', async () => {
    await renderPage();
    await press(buttonIn(SUSPENDED, 'Reactiva'));

    await fireEvent(screen.getByTestId('confirm-dialog-modal'), 'requestClose');

    expect(screen.queryByTestId('confirm-dialog')).toBeNull();
    expect(reactivate).not.toHaveBeenCalled();
  });

  it('gives the focus back to the «Suspèn» button that opened the dialog when it is cancelled', async () => {
    await openSuspend();
    sendEvent.mockClear();

    await press(screen.getByRole('button', { name: 'Cancel·la' }));

    await waitFor(() => expect(sendEvent).toHaveBeenCalledWith(expect.anything(), 'focus'));
  });

  it('gives the focus back to the button that opened the dialog when it is closed with Escape', async () => {
    await openSuspend();
    sendEvent.mockClear();

    await fireEvent(screen.getByTestId('suspend-dialog-modal'), 'requestClose');

    await waitFor(() => expect(sendEvent).toHaveBeenCalledWith(expect.anything(), 'focus'));
  });

  it('gives the focus back to the «Reactiva» button when its dialog is cancelled', async () => {
    await renderPage();
    await press(buttonIn(SUSPENDED, 'Reactiva'));
    sendEvent.mockClear();

    await press(screen.getByRole('button', { name: 'Cancel·la' }));

    await waitFor(() => expect(sendEvent).toHaveBeenCalledWith(expect.anything(), 'focus'));
  });

  // TG-78 criteri 14 (TG-694): confirmar també tanca el diàleg i el focus no es pot perdre.
  const focusTargets = () =>
    sendEvent.mock.calls.filter(([, event]) => event === 'focus').map(([target]) => target);

  // The target of the event is the instance of the button (a native tag on a device).
  const focusedButton = () =>
    (focusTargets()[0] as unknown as { props: { accessibilityLabel: string } }).props
      .accessibilityLabel;

  it('gives the focus to the new «Reactiva» button once a suspension is confirmed', async () => {
    await openSuspend();
    await fillReasonAndContinue('Insults al xat');
    sendEvent.mockClear();

    await press(screen.getByRole('button', { name: 'Suspèn el compte' }));

    await within(rowOf(TARGET)).findByRole('button', { name: 'Reactiva Pol Vidal' });
    await waitFor(() => expect(focusTargets()).toHaveLength(1));
    expect(focusedButton()).toBe('Reactiva Pol Vidal');
  });

  it('gives the focus to the new «Suspèn» button once a reactivation is confirmed', async () => {
    await renderPage();
    await press(buttonIn(SUSPENDED, 'Reactiva'));
    sendEvent.mockClear();

    await press(
      within(screen.getByTestId('confirm-dialog')).getByRole('button', { name: 'Reactiva' }),
    );

    await within(rowOf(SUSPENDED)).findByRole('button', { name: 'Suspèn Eva Soler' });
    await waitFor(() => expect(focusTargets()).toHaveLength(1));
    expect(focusedButton()).toBe('Suspèn Eva Soler');
  });

  it('gives the focus back to «Suspèn», the button that opened the dialog, when the suspension fails', async () => {
    suspend.mockRejectedValue(apiError('USER_NOT_FOUND', 404));
    await openSuspend();
    await fillReasonAndContinue('Insults al xat');
    sendEvent.mockClear();

    await press(screen.getByRole('button', { name: 'Suspèn el compte' }));

    await screen.findByRole('alert');
    expect(buttonIn(TARGET, 'Suspèn')).toBeOnTheScreen();
    await waitFor(() => expect(focusTargets()).toHaveLength(1));
    expect(focusedButton()).toBe('Suspèn Pol Vidal');
  });

  it('gives the focus back to «Reactiva», the button that opened the dialog, when the reactivation fails', async () => {
    reactivate.mockRejectedValue(apiError('ACCOUNT_NOT_SUSPENDABLE'));
    await renderPage();
    await press(buttonIn(SUSPENDED, 'Reactiva'));
    sendEvent.mockClear();

    await press(
      within(screen.getByTestId('confirm-dialog')).getByRole('button', { name: 'Reactiva' }),
    );

    await screen.findByRole('alert');
    expect(buttonIn(SUSPENDED, 'Reactiva')).toBeOnTheScreen();
    await waitFor(() => expect(focusTargets()).toHaveLength(1));
    expect(focusedButton()).toBe('Reactiva Eva Soler');
  });

  it('does not move the focus while the dialog is open', async () => {
    await renderPage();
    sendEvent.mockClear();

    await press(buttonIn(TARGET, 'Suspèn'));

    expect(screen.getByTestId('suspend-dialog')).toBeOnTheScreen();
    expect(sendEvent).not.toHaveBeenCalledWith(expect.anything(), 'focus');
  });

  // Review de la #231: with a state filter on, the row leaves the list once the action is done, and
  // the button that should take the focus leaves with it.
  async function filterBy(label: string, user: AdminUser) {
    await renderPage();
    await press(screen.getByRole('radio', { name: label }));
    await waitFor(() => expect(rowOf(user)).toBeOnTheScreen());
  }

  async function suspendWithActiveFilter() {
    await filterBy('Actius', TARGET);
    await press(buttonIn(TARGET, 'Suspèn'));
    await fillReasonAndContinue('Insults al xat');
    sendEvent.mockClear();
    await press(screen.getByRole('button', { name: 'Suspèn el compte' }));
    await waitFor(() => expect(screen.queryByTestId(`user-row-${TARGET.id}`)).toBeNull());
  }

  async function reactivateWithSuspendedFilter() {
    await filterBy('Suspesos', SUSPENDED);
    await press(buttonIn(SUSPENDED, 'Reactiva'));
    sendEvent.mockClear();
    await press(
      within(screen.getByTestId('confirm-dialog')).getByRole('button', { name: 'Reactiva' }),
    );
    await waitFor(() => expect(screen.queryByTestId(`user-row-${SUSPENDED.id}`)).toBeNull());
  }

  const focusedRole = () =>
    (focusTargets()[0] as unknown as { props: { accessibilityRole?: string } }).props
      .accessibilityRole;

  it('announces a suspension in the region of the screen even when the row leaves the list (filter «Actius»)', async () => {
    await suspendWithActiveFilter();

    await waitFor(() =>
      expect(screen.getByTestId('users-feedback')).toHaveTextContent(
        "S'ha suspès el compte de Pol Vidal.",
      ),
    );
  });

  it('gives the focus to the title of the page when the suspended row leaves the list (filter «Actius»)', async () => {
    await suspendWithActiveFilter();

    await waitFor(() => expect(focusTargets()).toHaveLength(1));
    expect(focusedRole()).toBe('header');
  });

  it('announces a reactivation in the region of the screen even when the row leaves the list (filter «Suspesos»)', async () => {
    await reactivateWithSuspendedFilter();

    await waitFor(() =>
      expect(screen.getByTestId('users-feedback')).toHaveTextContent(
        "S'ha reactivat el compte d'Eva Soler.",
      ),
    );
  });

  it('gives the focus to the title of the page when the reactivated row leaves the list (filter «Suspesos»)', async () => {
    await reactivateWithSuspendedFilter();

    await waitFor(() => expect(focusTargets()).toHaveLength(1));
    expect(focusedRole()).toBe('header');
  });

  // Review de la #231: some errors mean the account changed on the server meanwhile, so the refetch
  // after the error takes the row away or changes its button. The error and the focus must survive.
  /** The API refuses the action because the account is already in `change` on the server. */
  function changedOnServer(
    spy: jest.SpyInstance,
    user: AdminUser,
    change: Partial<AdminUser> | 'deleted',
    code: string,
    status = 409,
  ) {
    spy.mockImplementation(async () => {
      const index = server.findIndex((u) => u.id === user.id);
      if (change === 'deleted') server.splice(index, 1);
      else Object.assign(server[index]!, change);
      throw apiError(code, status);
    });
  }
  const ALREADY_SUSPENDED: Partial<AdminUser> = {
    status: 'suspended',
    suspension: { reason: 'Spam', at: '2026-12-02T09:00:00Z', by: ME.id, by_display_name: 'Ana' },
  };

  it('keeps the error on the screen when the row leaves the list after it (filter «Actius», ACCOUNT_ALREADY_SUSPENDED)', async () => {
    changedOnServer(suspend, TARGET, ALREADY_SUSPENDED, 'ACCOUNT_ALREADY_SUSPENDED');

    await suspendWithActiveFilter();

    await waitFor(() =>
      expect(screen.getByTestId('users-error')).toHaveTextContent('Aquest compte ja està suspès.'),
    );
  });

  it('gives the focus to the title when the row leaves the list after an error (filter «Actius»)', async () => {
    changedOnServer(suspend, TARGET, ALREADY_SUSPENDED, 'ACCOUNT_ALREADY_SUSPENDED');

    await suspendWithActiveFilter();

    await waitFor(() => expect(focusTargets()).toHaveLength(1));
    expect(focusedRole()).toBe('header');
  });

  it('gives the focus to the title when the account no longer exists (USER_NOT_FOUND, no filter)', async () => {
    changedOnServer(reactivate, SUSPENDED, 'deleted', 'USER_NOT_FOUND', 404);
    await renderPage();
    await press(buttonIn(SUSPENDED, 'Reactiva'));
    sendEvent.mockClear();

    await press(
      within(screen.getByTestId('confirm-dialog')).getByRole('button', { name: 'Reactiva' }),
    );

    await waitFor(() => expect(screen.queryByTestId(`user-row-${SUSPENDED.id}`)).toBeNull());
    expect(screen.getByTestId('users-error')).toHaveTextContent('No hem trobat aquest usuari.');
    await waitFor(() => expect(focusTargets()).toHaveLength(1));
    expect(focusedRole()).toBe('header');
  });

  it('gives the focus to the button the row has now when the account changed meanwhile (no filter)', async () => {
    changedOnServer(suspend, TARGET, ALREADY_SUSPENDED, 'ACCOUNT_ALREADY_SUSPENDED');
    await openSuspend();
    await fillReasonAndContinue('Insults al xat');
    sendEvent.mockClear();

    await press(screen.getByRole('button', { name: 'Suspèn el compte' }));

    await within(rowOf(TARGET)).findByRole('button', { name: 'Reactiva Pol Vidal' });
    expect(screen.getByTestId('users-error')).toHaveTextContent('Aquest compte ja està suspès.');
    await waitFor(() => expect(focusTargets()).toHaveLength(1));
    expect(focusedButton()).toBe('Reactiva Pol Vidal');
  });

  it('gives the focus to the title when the account was banned meanwhile and has no buttons left', async () => {
    changedOnServer(suspend, TARGET, { status: 'banned' }, 'ACCOUNT_NOT_SUSPENDABLE');
    await openSuspend();
    await fillReasonAndContinue('Insults al xat');
    sendEvent.mockClear();

    await press(screen.getByRole('button', { name: 'Suspèn el compte' }));

    await waitFor(() => expect(within(rowOf(TARGET)).getByText('Bloquejat')).toBeOnTheScreen());
    await waitFor(() => expect(focusTargets()).toHaveLength(1));
    expect(focusedRole()).toBe('header');
  });

  it('has controls reachable by keyboard: the buttons and the field are accessible elements', async () => {
    await openSuspend();

    for (const name of ['Continua', 'Cancel·la']) {
      expect(screen.getByRole('button', { name }).props.accessible).not.toBe(false);
    }
    expect(reasonField().props.editable).not.toBe(false);
    expect(reasonField().props.accessibilityLabel).toBe('Motiu de la suspensió');
  });

  it('makes the touch targets of the row actions at least 44 px', async () => {
    await renderPage();

    for (const button of [buttonIn(TARGET, 'Suspèn'), buttonIn(SUSPENDED, 'Reactiva')]) {
      expect(StyleSheet.flatten(button.props.style).minHeight).toBeGreaterThanOrEqual(44);
    }
    expect(touch.min).toBeGreaterThanOrEqual(44);
  });

  it('makes the touch targets of the dialog (field and buttons) at least 44 px', async () => {
    await openSuspend();

    for (const element of [
      reasonField(),
      screen.getByRole('button', { name: 'Continua' }),
      screen.getByRole('button', { name: 'Cancel·la' }),
    ]) {
      expect(StyleSheet.flatten(element.props.style).minHeight).toBeGreaterThanOrEqual(44);
    }
  });

  it('labels the field with its visible label, not only with the placeholder', async () => {
    await openSuspend();

    expect(screen.getByText('Motiu de la suspensió')).toBeOnTheScreen();
    expect(screen.getByLabelText('Motiu de la suspensió')).toBeOnTheScreen();
  });
});

// Review de la #231: a la web no hi ha `findNodeHandle` (llança) ni `sendAccessibilityEvent`, i
// tornar el focus feia petar la pantalla. Aquí es fa com a react-native-web.
describe('UserActions on the web (TG-78 criteris 13 i 14)', () => {
  beforeEach(() => {
    mockWeb = true;
    sendEvent.mockRestore();
    (AccessibilityInfo as { sendAccessibilityEvent?: unknown }).sendAccessibilityEvent = undefined;
  });

  afterEach(() => {
    AccessibilityInfo.sendAccessibilityEvent = nativeSendAccessibilityEvent;
  });

  it('cancelling the suspension dialog gives the focus back without breaking the screen', async () => {
    await openSuspend();

    await press(screen.getByRole('button', { name: 'Cancel·la' }));

    expect(screen.queryByTestId('suspend-dialog')).toBeNull();
    expect(buttonIn(TARGET, 'Suspèn')).toBeOnTheScreen();
  });

  it('confirming a reactivation moves the focus to the new button without breaking the screen', async () => {
    await renderPage();
    await press(buttonIn(SUSPENDED, 'Reactiva'));

    await press(
      within(screen.getByTestId('confirm-dialog')).getByRole('button', { name: 'Reactiva' }),
    );

    expect(
      await within(rowOf(SUSPENDED)).findByRole('button', { name: 'Suspèn Eva Soler' }),
    ).toBeOnTheScreen();
    expect(await screen.findByText(/reactivat/i)).toBeOnTheScreen();
  });
});
