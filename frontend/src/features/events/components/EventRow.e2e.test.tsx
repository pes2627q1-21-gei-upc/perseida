import { render, screen } from '@testing-library/react-native';

import { lunarEvent } from '../../../../__mocks__/events';
import { EventRow } from './EventRow';

it('TG-361 exposes the event and its follow action to mobile E2E', async () => {
  await render(
    <EventRow
      event={{ ...lunarEvent, status: 'upcoming' }}
      onPress={jest.fn()}
      onToggleSubscription={jest.fn()}
    />,
  );

  expect(screen.getByTestId(`event-row-${lunarEvent.id}`)).toBeOnTheScreen();
  expect(screen.getByTestId('event-subscription')).toBeOnTheScreen();
});
