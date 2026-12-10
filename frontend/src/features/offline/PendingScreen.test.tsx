/**
 * TG-66 #794 (PR 5b): the one screen of the pending and failed operations. A conflict
 * (STALE_WRITE) stays in the list and can only be discarded.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { createFakeOutbox, makeEntry } from '../../../__mocks__/outboxEntries';
import i18n from '../../shared/i18n';
import { PendingScreen } from './PendingScreen';

const mockOutbox = createFakeOutbox();
jest.mock('../../shared/offline/outbox', () => ({
  list: (userId: string) => mockOutbox.list(userId),
  subscribe: (listener: () => void) => mockOutbox.subscribe(listener),
  retry: (userId: string, id: number) => mockOutbox.retry(userId, id),
  discard: (userId: string, id: number) => mockOutbox.discard(userId, id),
}));

jest.mock('../auth/hooks/useCurrentUser', () => ({
  useCurrentUser: () => ({ data: { id: 'u1' } }),
}));

const mockRouter = {
  back: jest.fn(),
  canGoBack: jest.fn(() => true),
  push: jest.fn(),
  replace: jest.fn(),
};
jest.mock('expo-router', () => ({
  router: mockRouter,
  useRouter: () => mockRouter,
  useIsFocused: () => true,
}));

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

const ORDERED = [
  'outing_create',
  'post_create',
  'post_delete',
  'subscription_subscribe',
  'quiz_answer',
];

const kind = (name: string) => i18n.t(`offline.pending.kind.${name}`);
const status = (name: string) => i18n.t(`offline.pending.status.${name}`);
const retryText = () => i18n.t('offline.pending.retry');
const discardText = () => i18n.t('offline.pending.discard');

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** An accessible name that has the action and the operation, in any order. */
const named = (action: string, operation: string) =>
  new RegExp(`^(?=[\\s\\S]*${escape(action)})(?=[\\s\\S]*${escape(operation)})`);

const button = (action: string, operation: string) =>
  screen.queryByRole('button', { name: named(action, operation) });

async function renderScreen() {
  await render(
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <PendingScreen />
    </SafeAreaProvider>,
  );
  await act(async () => undefined);
}

/** The buttons of the shared ConfirmDialog: cancel first, confirm second. */
function dialogButtons() {
  return within(screen.getByTestId('confirm-dialog')).getAllByRole('button');
}

beforeEach(() => {
  mockOutbox.entries = [];
  mockOutbox.listeners.clear();
  jest.clearAllMocks();
});

describe('PendingScreen (TG-66 #794)', () => {
  it('has its title as a header and says when there is nothing waiting', async () => {
    await renderScreen();

    expect(screen.getByRole('header', { name: i18n.t('offline.pending.title') })).toBeOnTheScreen();
    expect(await screen.findByText(i18n.t('offline.pending.empty'))).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: new RegExp(escape(discardText())) })).toBeNull();
  });

  it('names each operation of the person, with its title or text, the oldest first', async () => {
    mockOutbox.entries = [
      makeEntry({ id: 1, kind: 'outing.create', payload: { title: 'Perseides al Montsec' } }),
      makeEntry({ id: 2, kind: 'post.create', payload: { text: 'Quin cel!' } }),
      makeEntry({ id: 3, kind: 'post.delete' }),
      makeEntry({ id: 4, kind: 'subscription.subscribe' }),
      makeEntry({ id: 5, kind: 'quiz.answer', payload: { title: 42 } }),
      makeEntry({ id: 6, userId: 'u2', kind: 'outing.delete' }),
      makeEntry({ id: 7, kind: 'chat.message', payload: { text: 'missatge de xat' } }),
    ];

    await renderScreen();

    expect(await screen.findByText(kind('outing_create'))).toBeOnTheScreen();
    expect(screen.getByText('Perseides al Montsec')).toBeOnTheScreen();
    expect(screen.getByText('Quin cel!')).toBeOnTheScreen();
    const anyKind = new RegExp(`^(${ORDERED.map((name) => escape(kind(name))).join('|')})$`);
    expect(screen.getAllByText(anyKind).map((node) => node.props.children)).toEqual(
      ORDERED.map(kind),
    );
    expect(screen.queryByText('42')).toBeNull();
    expect(screen.queryByText(kind('outing_delete'))).toBeNull();
    expect(screen.queryByText('missatge de xat')).toBeNull();
    expect(screen.queryByText(i18n.t('offline.pending.empty'))).toBeNull();
  });

  it('names a follow with the display name kept in its payload (TG-62)', async () => {
    mockOutbox.entries = [
      makeEntry({
        id: 1,
        kind: 'follow.set',
        resourceKey: 'user:u9',
        payload: { user_id: 'u9', following: true, display_name: 'Marta Vidal' },
      }),
      makeEntry({ id: 2, kind: 'follow.set', payload: { user_id: 'u8', following: false } }),
    ];

    await renderScreen();

    expect(await screen.findByText('Marta Vidal')).toBeOnTheScreen();
    // Each one says its direction: the first follows, the second stops following.
    expect(screen.getAllByText(kind('follow_set_follow'))).toHaveLength(1);
    expect(screen.getAllByText(kind('follow_set_unfollow'))).toHaveLength(1);
    expect(screen.queryByText(kind('unknown'))).toBeNull();
    expect(screen.queryByText('u8')).toBeNull();
  });

  it('says the status of each operation, with no reason unless it failed', async () => {
    mockOutbox.entries = [
      makeEntry({ id: 1, kind: 'outing.create' }),
      makeEntry({ id: 2, kind: 'post.create', status: 'sending' }),
      makeEntry({ id: 3, kind: 'quiz.answer', status: 'failed', errorCode: 'QUIZ_EXPIRED' }),
    ];

    await renderScreen();

    expect(await screen.findByText(status('pending'))).toBeOnTheScreen();
    expect(screen.getByText(status('sending'))).toBeOnTheScreen();
    expect(screen.getByText(status('failed'))).toBeOnTheScreen();
    expect(screen.getByText(i18n.t('errors.QUIZ_EXPIRED'))).toBeOnTheScreen();
    expect(screen.queryByText(i18n.t('errors.INTERNAL_ERROR'))).toBeNull();
  });

  it('explains a code without a text as an internal error', async () => {
    mockOutbox.entries = [makeEntry({ status: 'failed', errorCode: 'NOT_IN_THE_CATALOGUE' })];

    await renderScreen();

    expect(await screen.findByText(i18n.t('errors.INTERNAL_ERROR'))).toBeOnTheScreen();
    expect(screen.queryByText(/NOT_IN_THE_CATALOGUE/)).toBeNull();
  });

  it('explains a conflict and offers only to discard it', async () => {
    mockOutbox.entries = [
      makeEntry({ kind: 'outing.update', status: 'failed', errorCode: 'STALE_WRITE' }),
    ];

    await renderScreen();

    expect(await screen.findByText(i18n.t('errors.STALE_WRITE'))).toBeOnTheScreen();
    expect(button(retryText(), kind('outing_update'))).toBeNull();
    expect(button(discardText(), kind('outing_update'))).toBeOnTheScreen();
  });

  it('offers to retry only what failed, and to discard what is not being sent', async () => {
    mockOutbox.entries = [
      makeEntry({ id: 1, kind: 'outing.create' }),
      makeEntry({ id: 2, kind: 'post.create', status: 'sending' }),
      makeEntry({ id: 3, kind: 'quiz.answer', status: 'failed', errorCode: 'QUIZ_EXPIRED' }),
    ];
    await renderScreen();
    await screen.findByText(kind('outing_create'));

    expect(button(retryText(), kind('outing_create'))).toBeNull();
    expect(button(discardText(), kind('outing_create'))).toBeOnTheScreen();
    expect(button(retryText(), kind('post_create'))).toBeNull();
    expect(button(discardText(), kind('post_create'))).toBeNull();
    expect(button(retryText(), kind('quiz_answer'))).toBeOnTheScreen();
    expect(button(discardText(), kind('quiz_answer'))).toBeOnTheScreen();
  });

  it('retries the failed operation that was chosen', async () => {
    mockOutbox.entries = [
      makeEntry({ id: 3, kind: 'quiz.answer', status: 'failed', errorCode: 'QUIZ_EXPIRED' }),
      makeEntry({ id: 9, kind: 'post.create', status: 'failed', errorCode: 'POST_TEXT_EMPTY' }),
    ];
    await renderScreen();
    await screen.findByText(kind('quiz_answer'));

    await fireEvent.press(button(retryText(), kind('post_create'))!);

    expect(mockOutbox.retry).toHaveBeenCalledTimes(1);
    expect(mockOutbox.retry).toHaveBeenCalledWith('u1', 9);
    expect(mockOutbox.discard).not.toHaveBeenCalled();
  });

  it('asks before discarding, and discards nothing when cancelled', async () => {
    mockOutbox.entries = [makeEntry({ id: 5 })];
    await renderScreen();
    await screen.findByText(kind('outing_create'));
    expect(screen.queryByTestId('confirm-dialog')).toBeNull();

    await fireEvent.press(button(discardText(), kind('outing_create'))!);
    expect(mockOutbox.discard).not.toHaveBeenCalled();
    await fireEvent.press(dialogButtons()[0]);

    await waitFor(() => expect(screen.queryByTestId('confirm-dialog')).toBeNull());
    expect(mockOutbox.discard).not.toHaveBeenCalled();
  });

  it('discards the chosen operation once confirmed, and closes the dialog', async () => {
    mockOutbox.entries = [
      makeEntry({ id: 5 }),
      makeEntry({ id: 8, kind: 'post.update', status: 'failed', errorCode: 'STALE_WRITE' }),
    ];
    await renderScreen();
    await screen.findByText(kind('post_update'));

    await fireEvent.press(button(discardText(), kind('post_update'))!);
    await fireEvent.press(dialogButtons()[1]);

    await waitFor(() => expect(screen.queryByTestId('confirm-dialog')).toBeNull());
    expect(mockOutbox.discard).toHaveBeenCalledTimes(1);
    expect(mockOutbox.discard).toHaveBeenCalledWith('u1', 8);
    expect(mockOutbox.retry).not.toHaveBeenCalled();
  });
});

// TG-66 criteri 8 (review de la PR #272): a kind of operation without a name never shows its key.
it('names a kind of operation it does not know with a general text', async () => {
  mockOutbox.entries = [makeEntry({ kind: 'photo.upload' })];

  await renderScreen();

  expect(await screen.findByText('Canvi')).toBeOnTheScreen();
  expect(screen.queryByText(/offline\.pending\.kind/)).toBeNull();
});

// TG-66 (review de la PR #272): the dialog says it will not be sent, so it cannot stay once it is.
it('closes the discard dialog when the operation starts to be sent', async () => {
  mockOutbox.entries = [makeEntry({ id: 5 })];
  await renderScreen();
  await fireEvent.press(
    (await screen.findAllByRole('button', { name: new RegExp(discardText()) }))[0]!,
  );
  expect(screen.getByTestId('confirm-dialog')).toBeOnTheScreen();

  mockOutbox.entries = [makeEntry({ id: 5, status: 'sending' })];
  await act(async () => mockOutbox.emit());

  await waitFor(() => expect(screen.queryByTestId('confirm-dialog')).toBeNull());
});
