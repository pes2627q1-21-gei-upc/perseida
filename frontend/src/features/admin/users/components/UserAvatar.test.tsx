import { render, screen } from '@testing-library/react-native';

// Imported inside each test so a missing module fails that test (red), not the whole file.
// Fresh module per call: the safe-link regex is a module-level constant, so it is built when the
// module loads. Reloading it for every test makes Stryker's per-test coverage attribute the
// regex mutants to all the cases below, not only to the first test of the file.
// React stays the one of the test renderer: the theme (TG-947) reads a store with a hook, and a
// second copy of React in the isolated registry would have no renderer to run it.
const load = (): typeof import('./UserAvatar') => {
  let loaded: typeof import('./UserAvatar') | undefined;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const sharedReact = require('react');
  jest.isolateModules(() => {
    jest.doMock('react', () => sharedReact);
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    loaded = require('./UserAvatar');
  });
  return loaded as typeof import('./UserAvatar');
};

const ANA = { display_name: 'Ana Pérez', email: 'ana@example.test', avatar_url: null };

async function renderAvatar(user: {
  display_name: string | null;
  email: string;
  avatar_url: string | null;
}) {
  const { UserAvatar } = load();
  return render(<UserAvatar user={user} />);
}

describe('UserAvatar (TG-78 TG-691)', () => {
  it('shows the picture when the avatar is a plain https link', async () => {
    await renderAvatar({ ...ANA, avatar_url: 'https://lh3.example.test/ana.png' });

    const image = screen.getByTestId('user-avatar-image', { includeHiddenElements: true });
    expect(image.props.source).toEqual({ uri: 'https://lh3.example.test/ana.png' });
    // Decorative: the name is next to it, so the image has an empty alt text.
    expect(image).toHaveProp('alt', '');
    expect(screen.queryByText('AP', { includeHiddenElements: true })).toBeNull();
  });

  it.each([
    ['an http link', 'http://lh3.example.test/ana.png'],
    ['a javascript: link', 'javascript:alert(1)'],
    ['a data: link', 'data:image/png;base64,AAAA'],
    ['a link with credentials', 'https://user:pass@example.test/a.png'],
    ['a blank string', '   '],
  ])('never loads %s: it shows the initials instead', async (_name, avatar_url) => {
    await renderAvatar({ ...ANA, avatar_url });

    expect(screen.queryByTestId('user-avatar-image', { includeHiddenElements: true })).toBeNull();
    expect(screen.getByText('AP', { includeHiddenElements: true })).toBeOnTheScreen();
  });

  // The rule (ADR-0024): only plain https, with a host and without credentials in the address,
  // is loaded. Anything else falls back to the initials. Each case has its own test.
  it.each([
    ['http (no TLS)', 'http://host.example.test/a.png'],
    ['javascript:', 'javascript:alert(1)'],
    ['data:', 'data:image/png;base64,AAAA'],
    ['no protocol (//host/x)', '//host.example.test/a.png'],
    ['ftp://', 'ftp://host.example.test/a.png'],
    // Current behaviour, fixed on purpose: the protocol check is case-sensitive, so an upper-case
    // HTTPS:// link is rejected and the initials are shown (safe side: never loads by mistake).
    ['an upper-case protocol (HTTPS://)', 'HTTPS://host.example.test/a.png'],
    ['a mixed-case protocol (Https://)', 'Https://host.example.test/a.png'],
    ['credentials with password', 'https://usuari:clau@host.example.test/x'],
    ['credentials with user only', 'https://usuari@host.example.test/x'],
    ['a space after the path', 'https://host.example.test/x y'],
    ['a space inside the host', 'https://host .example.test/x'],
    ['a line break after the host', 'https://host.example.test\n/x'],
    ['a line break inside the path', 'https://host.example.test/x\ny'],
    ['a tab inside the host', 'https://host\t.example.test/x'],
    ['an empty host (https://)', 'https://'],
    ['an empty host with path (https:///x)', 'https:///x'],
    ['an empty host with query (https://?x=1)', 'https://?x=1'],
    ['an empty host with fragment (https://#f)', 'https://#f'],
    ['a raw prefix before the protocol', 'xhttps://host.example.test/x'],
    ['a raw prefix with text and a space', 'foo https://host.example.test/x'],
    ['a raw suffix after a space', 'https://host.example.test/x foo'],
    ['a raw prefix with a dash', '-https://host.example.test/x'],
    ['a protocol without slashes', 'https:host.example.test/x'],
    ['a protocol with one slash', 'https:/host.example.test/x'],
    ['credentials with an empty host before @', 'https://@host.example.test/x'],
    ['an @ right after the host in the query', 'https://user@host.example.test?x=1'],
    ['an empty string', ''],
    ['only blanks (tabs and line breaks)', ' \t\n '],
  ])('never loads %s: it shows the initials, not the picture', async (_name, avatar_url) => {
    await renderAvatar({ ...ANA, avatar_url });

    expect(screen.queryByTestId('user-avatar-image', { includeHiddenElements: true })).toBeNull();
    expect(screen.getByText('AP', { includeHiddenElements: true })).toBeOnTheScreen();
  });

  it('shows the initials when avatar_url is null', async () => {
    await renderAvatar({ ...ANA, avatar_url: null });

    expect(screen.queryByTestId('user-avatar-image', { includeHiddenElements: true })).toBeNull();
    expect(screen.getByText('AP', { includeHiddenElements: true })).toBeOnTheScreen();
  });

  it.each([
    ['a bare host', 'https://host.example.test'],
    ['a single-character host', 'https://h'],
    ['a host with a trailing slash', 'https://host.example.test/'],
    ['a host with port', 'https://host.example.test:8443/a.png'],
    ['a path, query and fragment', 'https://host.example.test/a/b.png?x=1#f'],
    ['a query right after the host', 'https://host.example.test?x=1'],
    ['a fragment right after the host', 'https://host.example.test#f'],
    // An @ after the host (path, query, fragment) is not a credential: only the authority counts.
    ['an @ in the path', 'https://host.example.test/@ana/a.png'],
    ['an @ in the query', 'https://host.example.test/a.png?mail=a@b'],
  ])('loads the picture for %s', async (_name, avatar_url) => {
    await renderAvatar({ ...ANA, avatar_url });

    const image = screen.getByTestId('user-avatar-image', { includeHiddenElements: true });
    expect(image.props.source).toEqual({ uri: avatar_url });
    expect(screen.queryByText('AP', { includeHiddenElements: true })).toBeNull();
  });

  it.each([
    ['spaces', '  https://host.example.test/a.png  ', 'https://host.example.test/a.png'],
    [
      'line breaks and tabs',
      '\n\thttps://host.example.test/a.png\n',
      'https://host.example.test/a.png',
    ],
  ])('trims the %s around a valid link before loading it', async (_name, avatar_url, expected) => {
    await renderAvatar({ ...ANA, avatar_url });

    const image = screen.getByTestId('user-avatar-image', { includeHiddenElements: true });
    expect(image.props.source).toEqual({ uri: expected });
  });

  it('shows the initials of the name when there is no avatar', async () => {
    await renderAvatar(ANA);

    expect(screen.getByText('AP', { includeHiddenElements: true })).toBeOnTheScreen();
  });

  it('shows the first letter of the email when there is no name', async () => {
    await renderAvatar({ display_name: null, email: 'marta@example.test', avatar_url: null });

    expect(screen.getByText('M', { includeHiddenElements: true })).toBeOnTheScreen();
  });

  it('is hidden from screen readers: it is decoration next to the name', async () => {
    await renderAvatar(ANA);

    const avatar = screen.getByTestId('user-avatar', { includeHiddenElements: true });
    expect(avatar).toHaveProp('accessibilityElementsHidden', true);
    expect(avatar).toHaveProp('importantForAccessibility', 'no-hide-descendants');
  });
});
