import { render, screen } from '@testing-library/react-native';

import i18n from '../../../../shared/i18n';

// Every icon as a plain view that says what it is, keeping the props it is given.
jest.mock('phosphor-react-native', () => {
  const { createElement } = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  const actual = jest.requireActual('phosphor-react-native');
  return new Proxy(actual, {
    get(target, name) {
      if (typeof name === 'string' && /^[A-Z]/.test(name)) {
        return (props: Record<string, unknown>) =>
          createElement(View, { ...props, testID: `icon-${name}` });
      }
      return target[name];
    },
  });
});

// Imported inside each test so a missing module fails that test (red), not the whole file.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const load = (): typeof import('./StatusBadge') => require('./StatusBadge');

type Status = 'active' | 'suspended' | 'banned';

async function renderBadge(status: Status) {
  const { StatusBadge } = load();
  return render(<StatusBadge status={status} />);
}

/** The name of the icon drawn inside the badge (the test id the mock gives it). */
function iconName(): string {
  const icons = screen.getAllByTestId(/^icon-/, { includeHiddenElements: true });
  expect(icons).toHaveLength(1);
  return String(icons[0].props.testID);
}

afterEach(async () => {
  await i18n.changeLanguage('ca');
});

describe('StatusBadge (TG-78 TG-691, state never only by colour)', () => {
  it.each([
    ['active', 'Actiu'],
    ['suspended', 'Suspès'],
    ['banned', 'Bloquejat'],
  ] as const)('writes the state %s as «%s»', async (status, text) => {
    await renderBadge(status);

    expect(screen.getByText(text)).toBeOnTheScreen();
  });

  it.each(['active', 'suspended', 'banned'] as const)(
    'draws an icon next to the text of %s, hidden from screen readers',
    async (status) => {
      await renderBadge(status);

      const wrapper = screen.getByTestId('status-badge-icon', { includeHiddenElements: true });
      expect(wrapper).toHaveProp('accessibilityElementsHidden', true);
      expect(wrapper).toHaveProp('importantForAccessibility', 'no-hide-descendants');
      expect(iconName()).toMatch(/^icon-[A-Z]/);
    },
  );

  it('uses a different icon for each state', async () => {
    const names: string[] = [];
    for (const status of ['active', 'suspended', 'banned'] as const) {
      const view = await renderBadge(status);
      names.push(iconName());
      await view.unmount();
    }

    expect(new Set(names).size).toBe(3);
  });

  it.each([
    ['es', 'active', 'Activo'],
    ['es', 'suspended', 'Suspendido'],
    ['es', 'banned', 'Bloqueado'],
    ['en', 'active', 'Active'],
    ['en', 'suspended', 'Suspended'],
    ['en', 'banned', 'Blocked'],
  ] as const)('speaks %s: %s is «%s»', async (language, status, text) => {
    await i18n.changeLanguage(language);

    await renderBadge(status);

    expect(screen.getByText(text)).toBeOnTheScreen();
  });
});
