import { render, screen } from '@testing-library/react-native';

import { MessageComposer } from './MessageComposer';

it('TG-361 exposes the message field and offline reason to mobile E2E', async () => {
  await render(<MessageComposer onSend={jest.fn()} disabledReason="Offline" />);

  expect(screen.getByTestId('chat-message-input')).toBeOnTheScreen();
  expect(screen.getByTestId('chat-disabled-reason')).toHaveTextContent('Offline');
  expect(screen.getByTestId('chat-send')).toBeDisabled();
});
