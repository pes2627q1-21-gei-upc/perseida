import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { touch } from '../../../shared/theme';
import type { RoomListEntry } from '../roomList';
import { RoomListItem } from './RoomListItem';

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

const NOW = new Date('2026-11-19T15:00:00Z');
// Same day as NOW at midday UTC: any device time zone keeps it on the 19th.
const SENT_TODAY = '2026-11-19T12:00:00Z';
const SENT_BEFORE = '2026-11-10T12:00:00Z';

function timeOf(iso: string) {
  return new Intl.DateTimeFormat('ca', { timeStyle: 'short' }).format(new Date(iso));
}
function dateOf(iso: string) {
  return new Intl.DateTimeFormat('ca', { dateStyle: 'short' }).format(new Date(iso));
}

function entry(overrides: Partial<RoomListEntry> = {}): RoomListEntry {
  return {
    kind: 'event',
    eventId: 'event-1',
    title: 'Leonids',
    startsAt: '2026-11-17T00:00:00Z',
    category: 'meteor_shower',
    lastMessage: { authorName: 'Laia', text: 'Hola a tothom!', sentAt: SENT_TODAY },
    ...overrides,
  };
}

async function renderItem(props: { entry: RoomListEntry; onPress?: () => void }) {
  await render(
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <RoomListItem now={NOW} {...props} />
    </SafeAreaProvider>,
  );
}

describe('RoomListItem (TG-469)', () => {
  it('shows the event title, the last message as «autor: text» and its time', async () => {
    await renderItem({ entry: entry() });

    expect(screen.getByText('Leonids')).toBeOnTheScreen();
    expect(screen.getByText('Laia: Hola a tothom!')).toBeOnTheScreen();
    expect(screen.getByText(timeOf(SENT_TODAY))).toBeOnTheScreen();
  });

  it('never cuts the event title (scalable text), but cuts the message preview', async () => {
    await renderItem({ entry: entry({ title: 'Pluja de meteors de les Leònides 2026' }) });

    const title = screen.getByText('Pluja de meteors de les Leònides 2026');
    expect(title.props.numberOfLines).toBeUndefined();
    expect(screen.getByText('Laia: Hola a tothom!').props.numberOfLines).toBe(2);
  });

  it('shows the date instead of the time when the message is from another day', async () => {
    await renderItem({
      entry: entry({ lastMessage: { authorName: 'Laia', text: 'Fa dies', sentAt: SENT_BEFORE } }),
    });

    expect(screen.getByText(dateOf(SENT_BEFORE))).toBeOnTheScreen();
  });

  it('says there are no messages yet, and shows no time, when the room is empty', async () => {
    await renderItem({ entry: entry({ lastMessage: undefined }) });

    expect(screen.getByText('Leonids')).toBeOnTheScreen();
    expect(screen.getByText('Encara no hi ha missatges')).toBeOnTheScreen();
    expect(screen.queryByText(timeOf(SENT_TODAY))).toBeNull();
  });

  it('uses a generic name when the author has no name', async () => {
    await renderItem({
      entry: entry({ lastMessage: { authorName: null, text: 'Bon vespre', sentAt: SENT_TODAY } }),
    });

    expect(screen.getByText('Una usuària de Perseida: Bon vespre')).toBeOnTheScreen();
  });

  it('TG-740 says the last message was hidden by moderation', async () => {
    await renderItem({
      entry: entry({
        lastMessage: { authorName: 'Laia', text: '', sentAt: SENT_TODAY, hidden: true },
      }),
    });

    expect(screen.getByText('Laia: Missatge ocultat per moderació')).toBeOnTheScreen();
  });

  it('is one accessible element named «títol, autor: text, hora»', async () => {
    await renderItem({ entry: entry() });

    const item = screen.getByLabelText(`Leonids, Laia: Hola a tothom!, ${timeOf(SENT_TODAY)}`);
    expect(item).toBeOnTheScreen();
    expect(item.props.accessible).toBe(true);
  });

  it('is named «títol, no hi ha missatges» when the room is empty', async () => {
    await renderItem({ entry: entry({ lastMessage: undefined }) });

    expect(screen.getByLabelText('Leonids, Encara no hi ha missatges')).toBeOnTheScreen();
  });

  describe('with onPress', () => {
    it('is a button with a target of at least 48 dp', async () => {
      await renderItem({ entry: entry(), onPress: jest.fn() });

      const button = screen.getByRole('button', {
        name: `Leonids, Laia: Hola a tothom!, ${timeOf(SENT_TODAY)}`,
      });
      expect(button).toHaveStyle({ minHeight: touch.min });
    });

    it('calls onPress when it is tapped', async () => {
      const onPress = jest.fn();
      await renderItem({ entry: entry(), onPress });

      await fireEvent.press(screen.getByRole('button'));

      expect(onPress).toHaveBeenCalledTimes(1);
    });
  });

  describe('without onPress', () => {
    it('is not a button, but it is still read as one element', async () => {
      await renderItem({ entry: entry() });

      expect(screen.queryByRole('button')).toBeNull();
      expect(
        screen.getByLabelText(`Leonids, Laia: Hola a tothom!, ${timeOf(SENT_TODAY)}`),
      ).toBeOnTheScreen();
    });
  });
});

describe('RoomListItem, the room of an outing (TG-668)', () => {
  const outing = (overrides: Partial<RoomListEntry> = {}): RoomListEntry => ({
    kind: 'outing',
    outingId: 'outing-1',
    title: 'Perseides al Montsec',
    startsAt: '2099-08-12T20:00:00Z',
    lastMessage: { authorName: 'Pau', text: 'Porto te', sentAt: SENT_TODAY },
    ...overrides,
  });

  it('says it is an outing with a visible label, not only with an icon', async () => {
    await renderItem({ entry: outing() });

    expect(screen.getByText('Sortida')).toBeOnTheScreen();
    expect(screen.getByText('Perseides al Montsec')).toBeOnTheScreen();
    expect(screen.getByText('Pau: Porto te')).toBeOnTheScreen();
  });

  it('is read as «Sortida, títol, autor: text, hora»', async () => {
    await renderItem({ entry: outing() });

    expect(
      screen.getByLabelText(`Sortida, Perseides al Montsec, Pau: Porto te, ${timeOf(SENT_TODAY)}`),
    ).toBeOnTheScreen();
  });

  it('has a test id of its own', async () => {
    await renderItem({ entry: outing() });

    expect(screen.getByTestId('chat-room-outing-outing-1')).toBeOnTheScreen();
  });

  it('names an outing whose title is not known «Xat de la sortida»', async () => {
    await renderItem({ entry: outing({ title: null, lastMessage: undefined }) });

    expect(screen.getByText('Xat de la sortida')).toBeOnTheScreen();
    expect(
      screen.getByLabelText('Sortida, Xat de la sortida, Encara no hi ha missatges'),
    ).toBeOnTheScreen();
  });

  it('is a button with a target of at least 48 dp when it can be opened', async () => {
    const onPress = jest.fn();
    await renderItem({ entry: outing(), onPress });

    const button = screen.getByRole('button');
    expect(button).toHaveStyle({ minHeight: touch.min });
    await fireEvent.press(button);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('does not label an event row as an outing', async () => {
    await renderItem({ entry: entry() });

    expect(screen.queryByText('Sortida')).toBeNull();
  });
});
