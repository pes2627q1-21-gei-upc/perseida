import { fireEvent, render, screen, within } from '@testing-library/react-native';

import { myOuting, otherOuting } from '../../../../__mocks__/outings';
import { touch } from '../../../shared/theme';
import type { Outing } from '../api/outings';
import { OutingDetail } from './OutingDetail';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('../../events/hooks/useEvents', () => ({ useMapEvents: () => ({ data: { all: [] } }) }));

const joined = { ...otherOuting, is_participant: true } as Outing;
const notJoined = { ...otherOuting, is_participant: false } as Outing;

async function renderDetail(
  outing: Outing,
  { isAuthor = false, busy = false, withMembership = true } = {},
) {
  const membership = {
    busy,
    onJoin: jest.fn(),
    onLeave: jest.fn(),
    onOpenChat: jest.fn(),
    onAddToCalendar: jest.fn(),
    addingToCalendar: false,
  };
  await render(
    <OutingDetail
      outing={outing}
      isAuthor={isAuthor}
      onEdit={jest.fn()}
      onDelete={jest.fn()}
      membership={withMembership ? membership : undefined}
    />,
  );
  return membership;
}

describe('OutingDetail, taking part in the outing (TG-668)', () => {
  describe('someone who is not in it', () => {
    it('can join it, and has no chat and no way to leave', async () => {
      const membership = await renderDetail(notJoined);

      await fireEvent.press(screen.getByRole('button', { name: "Apunta-m'hi" }));

      expect(membership.onJoin).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('button', { name: 'Xat de la sortida' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Surt de la sortida' })).toBeNull();
    });

    it('has a join button of at least 48 dp', async () => {
      await renderDetail(notJoined);

      expect(screen.getByRole('button', { name: "Apunta-m'hi" })).toHaveStyle({
        minHeight: touch.min,
      });
    });
  });

  describe('someone who is in it', () => {
    it('can open the chat of the outing', async () => {
      const membership = await renderDetail(joined);

      await fireEvent.press(screen.getByRole('button', { name: 'Xat de la sortida' }));

      expect(membership.onOpenChat).toHaveBeenCalledTimes(1);
    });

    it('can leave it', async () => {
      const membership = await renderDetail(joined);

      await fireEvent.press(screen.getByRole('button', { name: 'Surt de la sortida' }));

      expect(membership.onLeave).toHaveBeenCalledTimes(1);
    });

    it('cannot join it again', async () => {
      await renderDetail(joined);

      expect(screen.queryByRole('button', { name: "Apunta-m'hi" })).toBeNull();
    });
  });

  describe('the author', () => {
    it('has the chat but is never offered to leave her own outing', async () => {
      await renderDetail(myOuting, { isAuthor: true });

      expect(screen.getByRole('button', { name: 'Xat de la sortida' })).toBeOnTheScreen();
      expect(screen.queryByRole('button', { name: 'Surt de la sortida' })).toBeNull();
      expect(screen.queryByRole('button', { name: "Apunta-m'hi" })).toBeNull();
    });
  });

  describe('the bar of actions (TG-868)', () => {
    const namesInBar = () =>
      within(screen.getByTestId('outing-actions'))
        .getAllByRole('button')
        .map((button) => button.props.accessibilityLabel);

    it('has chat, edit and delete for the author, with short names to see', async () => {
      await renderDetail(myOuting, { isAuthor: true });

      expect(namesInBar()).toEqual([
        'Xat de la sortida',
        'Calendari: afegeix la sortida',
        'Edita',
        'Esborra',
      ]);
      expect(screen.getByText('Xat')).toBeOnTheScreen();
      // The same drawing as the chats tab of the navigation bar.
      expect(screen.getByTestId(/^phosphor-react-native-chats-(?!circle)/)).toBeOnTheScreen();
    });

    it('has chat and leave for someone who is in it, with no divider', async () => {
      await renderDetail(joined);

      expect(namesInBar()).toEqual([
        'Xat de la sortida',
        'Calendari: afegeix la sortida',
        'Surt de la sortida',
      ]);
      expect(screen.getByText('Surt')).toBeOnTheScreen();
      expect(screen.queryByTestId('outing-actions-divider')).toBeNull();
    });

    it('adds the outing to the calendar, with the calendar icon', async () => {
      const membership = await renderDetail(joined);

      const button = screen.getByRole('button', { name: 'Calendari: afegeix la sortida' });
      expect(within(button).getByTestId(/^phosphor-react-native-calendar-dots-/)).toBeOnTheScreen();
      await fireEvent.press(button);

      expect(membership.onAddToCalendar).toHaveBeenCalledTimes(1);
    });

    it('is not there for someone who is not in it: only the join button', async () => {
      await renderDetail(notJoined);

      expect(screen.queryByTestId('outing-actions')).toBeNull();
    });
  });

  describe('while the change is on its way', () => {
    it('the join button is busy and ignores taps', async () => {
      const membership = await renderDetail(notJoined, { busy: true });

      const button = screen.getByRole('button', { name: "Apunta-m'hi" });
      expect(button).toBeBusy();
      await fireEvent.press(button);
      expect(membership.onJoin).not.toHaveBeenCalled();
    });

    it('the leave button is busy and ignores taps', async () => {
      const membership = await renderDetail(joined, { busy: true });

      const button = screen.getByRole('button', { name: 'Surt de la sortida' });
      expect(button).toBeBusy();
      await fireEvent.press(button);
      expect(membership.onLeave).not.toHaveBeenCalled();
    });
  });

  it('shows none of this when the screen gives no membership', async () => {
    await renderDetail(notJoined, { withMembership: false });

    expect(screen.queryByRole('button', { name: "Apunta-m'hi" })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Xat de la sortida' })).toBeNull();
  });
});
