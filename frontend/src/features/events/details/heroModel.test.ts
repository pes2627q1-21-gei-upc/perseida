import i18n from '../../../shared/i18n';
import { lunarEvent, launchEvent, AFTER_THE_EVENTS, setToday } from '../../../../__mocks__/events';
import { heroModel } from './heroModel';

const t = i18n.t.bind(i18n);
const active = { ...lunarEvent, status: 'active' as const };
const upcoming = { ...launchEvent, status: 'upcoming' as const };

beforeEach(() => setToday());
afterEach(() => jest.useRealTimers());

describe('heroModel', () => {
  it('takes the title, the time and the place of the event of the map', () => {
    const model = heroModel(upcoming, 'launch', t, 'ca');

    expect(model.title).toBe(launchEvent.title);
    expect(model.whenText).toContain('2026');
    expect(model.whereText).toBe(
      t('events.location.coordinates', {
        latitude: t('events.location.north', { value: '28,56' }),
        longitude: t('events.location.west', { value: '80,58' }),
      }),
    );
  });

  it('says where it can be seen from when the event has no place', () => {
    expect(heroModel(active, 'lunar', t, 'ca').whereText).toBe(t('events.location.anywhere'));
  });

  it('names the category of the sheet in the language of the app', () => {
    expect(heroModel(upcoming, 'launch', t, 'ca').categoryLabel).toBe(t('events.category.launch'));
    expect(heroModel(active, 'meteor_shower', t, 'ca').categoryLabel).toBe(
      t('events.category.meteor_shower'),
    );
  });

  it('says it is active only for an active event', () => {
    expect(heroModel(active, 'lunar', t, 'ca').activeLabel).toBe(t('events.status.active'));
    expect(heroModel(upcoming, 'launch', t, 'ca').activeLabel).toBeNull();
  });

  it('degrades when the event is not among the ones of the map: the page, no time, no place', () => {
    const model = heroModel(undefined, 'solar', t, 'ca');

    expect(model).toEqual({
      title: t('events.details.title'),
      categoryLabel: t('events.category.solar'),
      activeLabel: null,
      whenText: null,
      whereText: null,
    });
  });
});

describe('heroModel: an ended event (TG-972)', () => {
  it('says it has ended', () => {
    setToday(AFTER_THE_EVENTS);

    expect(heroModel(active, 'lunar', t, 'ca').activeLabel).toBe(t('events.status.ended'));
  });
});
