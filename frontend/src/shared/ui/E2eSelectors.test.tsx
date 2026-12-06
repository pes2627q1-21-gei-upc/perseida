import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { GelButton } from './GelButton';
import { GelIconButton } from './GelIconButton';
import { GelSegmented } from './GelSegmented';

it('TG-361 exposes explicitly supplied button and segment IDs', async () => {
  await render(
    <>
      <GelButton label="Open" {...({ testID: 'open-action' } as object)} onPress={jest.fn()} />
      <GelIconButton
        label="Send"
        {...({ testID: 'send-action' } as object)}
        icon={<Text>icon</Text>}
        onPress={jest.fn()}
      />
      <GelSegmented
        accessibilityLabel="Events"
        {...({ testID: 'events-tabs' } as object)}
        options={[{ value: 'mine', label: 'Mine' }]}
        value="mine"
        onChange={jest.fn()}
      />
    </>,
  );
  expect(screen.getByTestId('open-action')).toBeOnTheScreen();
  expect(screen.getByTestId('send-action')).toBeOnTheScreen();
  expect(screen.getByTestId('events-tabs-mine')).toBeOnTheScreen();
});
