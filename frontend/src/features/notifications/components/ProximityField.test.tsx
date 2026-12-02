import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Location from 'expo-location';

import i18n from '../../../shared/i18n';
import { ProximityField } from './ProximityField';

// TG-74 (task TG-678): the proximity filter of the notification preferences.
jest.mock('expo-location', () => ({
  requestForegroundPermissionsAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
  getForegroundPermissionsAsync: jest.fn(),
}));

const permission = jest.mocked(Location.requestForegroundPermissionsAsync);
const position = jest.mocked(Location.getCurrentPositionAsync);

const t = (key: string) => i18n.t(key);
const BARCELONA = { latitude: 41.3874, longitude: 2.1686 };
const SAVED = { ...BARCELONA, radius_km: 100 };

const useLocation = () =>
  screen.getByRole('button', { name: t('notifications.proximity.useLocation') });
const clear = () => screen.getByRole('button', { name: t('notifications.proximity.clear') });
const radius = (km: 50 | 100 | 500) =>
  screen.getByRole('radio', { name: t(`notifications.proximity.radius.${km}`) });

function grant() {
  permission.mockResolvedValue({ status: 'granted' } as Location.LocationPermissionResponse);
  position.mockResolvedValue({ coords: BARCELONA, timestamp: 0 } as Location.LocationObject);
}

beforeEach(async () => {
  await i18n.changeLanguage('ca');
});

afterEach(() => jest.resetAllMocks());

describe('ProximityField (TG-74)', () => {
  describe('without a saved place', () => {
    it('offers «Fes servir la meva ubicació» and nothing else', async () => {
      await render(<ProximityField value={null} onChange={jest.fn()} />);

      expect(useLocation()).toBeOnTheScreen();
      expect(screen.queryByLabelText(t('notifications.proximity.radiusLabel'))).toBeNull();
      expect(screen.queryByRole('button', { name: t('notifications.proximity.clear') })).toBeNull();
    });

    it('does not ask for the permission until the button is pressed', async () => {
      await render(<ProximityField value={null} onChange={jest.fn()} />);

      expect(permission).not.toHaveBeenCalled();
    });

    it('sets the place of the device with a radius of 100 km when the permission is granted', async () => {
      grant();
      const onChange = jest.fn();
      await render(<ProximityField value={null} onChange={onChange} />);

      await fireEvent.press(useLocation());

      await waitFor(() => expect(onChange).toHaveBeenCalledWith({ ...BARCELONA, radius_km: 100 }));
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it('does not change anything and explains it when the permission is denied', async () => {
      permission.mockResolvedValue({ status: 'denied' } as Location.LocationPermissionResponse);
      const onChange = jest.fn();
      await render(<ProximityField value={null} onChange={onChange} />);

      await fireEvent.press(useLocation());

      const hint = await screen.findByText(t('notifications.proximity.denied'));
      expect(hint.props.accessibilityLiveRegion).toBe('polite');
      expect(onChange).not.toHaveBeenCalled();
      expect(useLocation()).toBeOnTheScreen();
    });

    it('does not change anything and explains it when the position is not available', async () => {
      permission.mockResolvedValue({ status: 'granted' } as Location.LocationPermissionResponse);
      position.mockRejectedValue(new Error('Location services are disabled'));
      const onChange = jest.fn();
      await render(<ProximityField value={null} onChange={onChange} />);

      await fireEvent.press(useLocation());

      const hint = await screen.findByText(t('notifications.proximity.unavailable'));
      expect(hint.props.accessibilityLiveRegion).toBe('polite');
      expect(onChange).not.toHaveBeenCalled();
      expect(useLocation()).toBeOnTheScreen();
    });
  });

  describe('with a saved place', () => {
    it('says the place is saved and never shows the coordinates', async () => {
      await render(<ProximityField value={SAVED} onChange={jest.fn()} />);

      expect(screen.getByText(t('notifications.proximity.saved'))).toBeOnTheScreen();
      expect(screen.queryByText(/41\.3/)).toBeNull();
      expect(screen.queryByText(/2\.16/)).toBeNull();
      expect(screen.queryByText(/41,3/)).toBeNull();
    });

    it('shows the radius selector with 50, 100 and 500 km, the saved one selected', async () => {
      await render(<ProximityField value={{ ...SAVED, radius_km: 500 }} onChange={jest.fn()} />);

      // RNTL 14 does not see the GelSegmented container by role (it is not `accessible`).
      expect(
        screen.getByLabelText(t('notifications.proximity.radiusLabel')).props.accessibilityRole,
      ).toBe('radiogroup');
      expect(screen.getAllByRole('radio')).toHaveLength(3);
      expect(radius(50)).not.toBeChecked();
      expect(radius(100)).not.toBeChecked();
      expect(radius(500)).toBeChecked();
    });

    it('changes the radius keeping the same place', async () => {
      const onChange = jest.fn();
      await render(<ProximityField value={SAVED} onChange={onChange} />);

      await fireEvent.press(radius(50));

      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledWith({ ...BARCELONA, radius_km: 50 });
    });

    it('removes the filter with «Treu el filtre»', async () => {
      const onChange = jest.fn();
      await render(<ProximityField value={SAVED} onChange={onChange} />);

      await fireEvent.press(clear());

      expect(onChange).toHaveBeenCalledWith(null);
    });

    it('does not offer «Fes servir la meva ubicació» any more', async () => {
      await render(<ProximityField value={SAVED} onChange={jest.fn()} />);

      expect(
        screen.queryByRole('button', { name: t('notifications.proximity.useLocation') }),
      ).toBeNull();
    });

    it('gives the buttons and the radius options a touch target of at least 48 pt', async () => {
      await render(<ProximityField value={SAVED} onChange={jest.fn()} />);

      expect(clear()).toHaveStyle({ minHeight: 48 });
      expect(radius(50)).toHaveStyle({ minHeight: 48 });
    });
  });

  it.each(['ca', 'es', 'en'])('has no raw i18n key on screen in %s', async (language) => {
    await i18n.changeLanguage(language);
    await render(<ProximityField value={SAVED} onChange={jest.fn()} />);

    expect(screen.queryByText(/notifications\./)).toBeNull();
    expect(screen.getByText(t('notifications.proximity.saved'))).toBeOnTheScreen();
  });
});
