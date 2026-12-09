import { fireEvent, render, screen } from '@testing-library/react-native';

import i18n from '../../../shared/i18n';
import { touch } from '../../../shared/theme';
import { UserName } from '../components/UserName';

const mockPush = jest.fn();
const mockOpenUserCard = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
// TG-62: the name opens the quick card of the user, which has its own tests.
jest.mock('../../follows/components/UserQuickCardProvider', () => ({
  useUserQuickCard: () => ({ openUserCard: mockOpenUserCard }),
}));

beforeEach(async () => {
  mockPush.mockClear();
  mockOpenUserCard.mockClear();
  await i18n.changeLanguage('ca');
});

describe('UserName (TG-669 criterion 1)', () => {
  it('is a link named after the user, with a hint that says where it goes', async () => {
    await render(<UserName userId="u-1" name="Marta Vidal" />);

    const link = screen.getByRole('link', { name: 'Marta Vidal' });
    expect(link.props.accessibilityHint).toBe('Obre el perfil de Marta Vidal');
    expect(screen.getByText('Marta Vidal')).toBeOnTheScreen();
  });

  it('opens the quick card of that user when pressed, instead of going to the profile (TG-62)', async () => {
    await render(<UserName userId="u-1" name="Marta Vidal" />);

    await fireEvent.press(screen.getByRole('link', { name: 'Marta Vidal' }));

    expect(mockOpenUserCard).toHaveBeenCalledTimes(1);
    expect(mockOpenUserCard).toHaveBeenCalledWith({ id: 'u-1', name: 'Marta Vidal' });
    // The profile is one more press away, in «Veure perfil» of the card.
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('opens nothing until it is pressed', async () => {
    await render(<UserName userId="u-1" name="Marta Vidal" />);

    expect(mockOpenUserCard).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('is underlined, so the link is not told apart by colour alone (WCAG 1.4.1)', async () => {
    await render(<UserName userId="u-1" name="Marta Vidal" />);

    expect(screen.getByText('Marta Vidal')).toHaveStyle({ textDecorationLine: 'underline' });
  });

  it('keeps the text style of the place where it is used', async () => {
    await render(<UserName userId="u-1" name="Marta Vidal" textStyle={{ fontSize: 31 }} />);

    expect(screen.getByText('Marta Vidal')).toHaveStyle({ fontSize: 31 });
  });

  it('has a target of at least 24 CSS px (WCAG 2.5.8)', async () => {
    await render(<UserName userId="u-1" name="Marta Vidal" />);

    const link = screen.getByRole('link', { name: 'Marta Vidal' });
    expect(link).toHaveStyle({ minHeight: 24, justifyContent: 'center' });
  });

  it('is at least 24 wide too, so a short name still reaches the touch minimum with the slop', async () => {
    await render(<UserName userId="u-1" name="Jo" textStyle={{ fontSize: 12 }} />);

    const link = screen.getByRole('link', { name: 'Jo' });
    const slop = link.props.hitSlop as number;
    expect(link).toHaveStyle({ minWidth: 24 });
    expect(24 + 2 * slop).toBe(touch.min);
  });

  it('can be tapped from at least 44 pt around it, without growing the line', async () => {
    await render(<UserName userId="u-1" name="Marta Vidal" />);

    const link = screen.getByRole('link', { name: 'Marta Vidal' });
    const slop = link.props.hitSlop as number;
    // The slop grows the 24 pt line to the touch minimum, no more and no less.
    expect(24 + 2 * slop).toBe(touch.min);
  });

  it('is plain text, not a link, without a user id (own name, unknown author)', async () => {
    await render(<UserName name="Tu" />);

    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText('Tu')).toBeOnTheScreen();
    expect(screen.getByText('Tu')).not.toHaveStyle({ textDecorationLine: 'underline' });
  });

  it('is not pressable without a user id: it has no card to open (TG-62)', async () => {
    await render(<UserName name="Tu" />);

    await fireEvent.press(screen.getByText('Tu'));

    expect(mockOpenUserCard).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('passes its test id to the link', async () => {
    await render(<UserName userId="u-1" name="Marta" testID="who" />);

    expect(screen.getByTestId('who')).toBeOnTheScreen();
  });
});
