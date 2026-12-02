import { render, screen } from '@testing-library/react-native';

// Imported inside each test so a missing module fails that test (red), not the whole file.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const load = (): typeof import('./UserAvatar') => require('./UserAvatar');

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
