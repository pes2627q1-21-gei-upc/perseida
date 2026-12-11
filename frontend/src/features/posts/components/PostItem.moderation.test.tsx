import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react-native';

import { EVENT_ID, makePost } from '../../../../__mocks__/posts';
import type { Post } from '../api/posts';
import { PostItem } from './PostItem';

// SecureStore is native: an in-memory store stands in for the device keychain.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});
// The call to the API of reports has its own tests: here it is the boundary.
jest.mock('../../reports/api/reports', () => ({ createReport: jest.fn() }));
// The icons as plain views that say what they are and their weight, so the test can read them.
jest.mock('phosphor-react-native', () => {
  const { createElement } = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  const icon =
    (name: string) =>
    ({ weight }: { weight?: string }) =>
      createElement(View, { testID: `icon-${name}`, weight });
  return {
    ...jest.requireActual('phosphor-react-native'),
    HourglassMedium: icon('HourglassMedium'),
    Eye: icon('Eye'),
    Prohibit: icon('Prohibit'),
  };
});

const PENDING = "S'està avaluant";
const IN_REVIEW = 'En revisió';
const REJECTED = 'Rebutjat';
const ONLY_YOU = "Només tu el veus fins que s'aprovi";
const ONLY_YOU_REJECTED = 'Només tu el veus';
const HIDDEN = { includeHiddenElements: true };
const icons = (name: string) => screen.queryAllByTestId(`icon-${name}`, HIDDEN);

let client: QueryClient;

async function renderItem(post: Post, own: boolean | undefined) {
  return render(
    <QueryClientProvider client={client}>
      <PostItem eventId={EVENT_ID} post={post} own={own} />
    </QueryClientProvider>,
  );
}
function expectNoStatus() {
  expect(screen.queryByText(PENDING, HIDDEN)).toBeNull();
  expect(screen.queryByText(IN_REVIEW, HIDDEN)).toBeNull();
  expect(screen.queryByText(REJECTED, HIDDEN)).toBeNull();
  expect(icons('HourglassMedium')).toHaveLength(0);
  expect(icons('Eye')).toHaveLength(0);
  expect(icons('Prohibit')).toHaveLength(0);
}

beforeEach(() => {
  client = new QueryClient();
});
afterEach(() => client.clear());

describe('tg81 PostItem: the author sees the moderation status of her post (TG-81)', () => {
  it('tg81 post: her own post while it is checked says «S’està avaluant» with an hourglass', async () => {
    await renderItem(makePost(1, { moderation_status: 'pending' }), true);

    expect(screen.getByText(PENDING, HIDDEN)).toBeTruthy();
    expect(icons('HourglassMedium')).toHaveLength(1);
    expect(icons('HourglassMedium')[0]?.props.weight).toBe('regular');
    expect(icons('Eye')).toHaveLength(0);
    expect(screen.getByLabelText(`${PENDING}. ${ONLY_YOU}`)).toBeTruthy();
    expect(screen.getByText('Publicació 1')).toBeTruthy();
  });

  it('tg81 post: her own post under review says «En revisió» with an eye', async () => {
    await renderItem(makePost(1, { moderation_status: 'in_review' }), true);

    expect(screen.getByText(IN_REVIEW, HIDDEN)).toBeTruthy();
    expect(icons('Eye')).toHaveLength(1);
    expect(icons('Eye')[0]?.props.weight).toBe('regular');
    expect(icons('HourglassMedium')).toHaveLength(0);
    expect(screen.getByLabelText(`${IN_REVIEW}. ${ONLY_YOU}`)).toBeTruthy();
  });

  it('tg81 post: her own approved post without a revision shows no status', async () => {
    await renderItem(makePost(1), true);

    expectNoStatus();
    expect(screen.getByText('Publicació 1')).toBeTruthy();
  });

  it.each([
    ['pending', PENDING],
    ['in_review', IN_REVIEW],
  ] as const)(
    'tg81 post: with a revision %s she sees its text and its status, not the published text',
    async (status, text) => {
      const post = makePost(1, {
        edited_at: '2026-11-18T10:00:00Z',
        pending_revision: { text: 'Text nou', status },
      });
      await renderItem(post, true);

      expect(screen.getByText('Text nou')).toBeTruthy();
      expect(screen.queryByText('Publicació 1')).toBeNull();
      expect(screen.getByText(text, HIDDEN)).toBeTruthy();
      expect(screen.getByLabelText(`${text}. ${ONLY_YOU}`)).toBeTruthy();
      // Next to «editada», not instead of it.
      expect(screen.getByText('editada')).toBeTruthy();
    },
  );

  it('tg81 post: the edit form starts from the text of the revision', async () => {
    const post = makePost(1, { pending_revision: { text: 'Text nou', status: 'pending' } });
    await renderItem(post, true);

    await fireEvent.press(screen.getByRole('button', { name: 'Edita' }));

    expect(screen.getByLabelText('La teva publicació').props.value).toBe('Text nou');
  });

  it.each(['pending', 'in_review'] as const)(
    'tg81 post: the post %s of someone else shows its text and no status',
    async (status) => {
      await renderItem(makePost(1, { moderation_status: status }), false);

      expectNoStatus();
      expect(screen.getByText('Publicació 1')).toBeTruthy();
    },
  );

  it('tg81 post: no status while it is not known whose the post is', async () => {
    await renderItem(makePost(1, { moderation_status: 'pending' }), undefined);

    expectNoStatus();
  });
});

describe('tg81 PostItem: the status of her post is an element of its own (TG-81)', () => {
  it.each([
    ['pending', PENDING],
    ['in_review', IN_REVIEW],
  ] as const)(
    'tg81 post: her own post %s has one element a screen reader reads with its status',
    async (status, text) => {
      await renderItem(makePost(1, { moderation_status: status }), true);

      const notes = screen.queryAllByLabelText(`${text}. ${ONLY_YOU}`);
      expect(notes).toHaveLength(1);
      expect(notes[0]).toHaveProp('accessible', true);
    },
  );
});

describe('tg812 PostItem: rejected post and rejected revision (TG-812)', () => {
  it('tg812 post: her own rejected post shows «Rebutjat», hides Edit, and keeps Delete', async () => {
    await renderItem(makePost(1, { moderation_status: 'rejected' }), true);

    expect(screen.getByText(REJECTED, HIDDEN)).toBeTruthy();
    expect(icons('Prohibit')).toHaveLength(1);
    expect(screen.getByLabelText(`${REJECTED}. ${ONLY_YOU_REJECTED}`)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Edita' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Esborra' })).toBeTruthy();
  });

  it('tg812 post: her own approved post with a rejected revision shows «Rebutjat» and keeps Edit', async () => {
    const post = makePost(1, {
      edited_at: '2026-11-18T10:00:00Z',
      pending_revision: { text: 'Text nou', status: 'rejected' },
    });
    await renderItem(post, true);

    expect(screen.getByText('Text nou')).toBeTruthy();
    expect(screen.getByText(REJECTED, HIDDEN)).toBeTruthy();
    expect(screen.getByLabelText(`${REJECTED}. ${ONLY_YOU_REJECTED}`)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Edita' }));
    expect(screen.getByLabelText('La teva publicació').props.value).toBe('Text nou');
  });
});
