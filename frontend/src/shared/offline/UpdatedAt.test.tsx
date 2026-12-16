/**
 * TG-66 #793 (PR 5b): «updated on…», only while offline, so the person knows how old what she is
 * reading is.
 */
import { act, render, screen } from '@testing-library/react-native';

import { setConnection, UPDATED_AT, updatedAtText } from '../../../__mocks__/updatedAt';
import i18n from '../i18n';
import { UpdatedAt } from './UpdatedAt';

afterEach(async () => {
  await setConnection(true);
  await act(async () => {
    await i18n.changeLanguage('ca');
  });
});

describe('UpdatedAt (TG-66 #793)', () => {
  it.each(['ca', 'es', 'en'])(
    'says offline when the data was read, with the date in %s',
    async (language) => {
      await i18n.changeLanguage(language);
      await setConnection(false);

      await render(<UpdatedAt at={UPDATED_AT} />);

      const date = new Intl.DateTimeFormat(language, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(UPDATED_AT);
      expect(screen.getByText(updatedAtText())).toBeOnTheScreen();
      expect(screen.getByText(date, { exact: false })).toBeOnTheScreen();
    },
  );

  it('shows nothing while online', async () => {
    await setConnection(true);

    await render(<UpdatedAt at={UPDATED_AT} />);

    expect(screen.toJSON()).toBeNull();
  });

  it('shows nothing without data (at = 0)', async () => {
    await setConnection(false);

    await render(<UpdatedAt at={0} />);

    expect(screen.toJSON()).toBeNull();
  });

  it('appears when the connection drops and goes when it is back', async () => {
    await setConnection(true);
    await render(<UpdatedAt at={UPDATED_AT} />);

    await setConnection(false);
    expect(screen.getByText(updatedAtText())).toBeOnTheScreen();

    await setConnection(true);
    expect(screen.queryByText(updatedAtText())).toBeNull();
  });
});
