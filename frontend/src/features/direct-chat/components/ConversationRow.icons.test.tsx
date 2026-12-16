import { render } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { weightOf } from '../../../../__mocks__/phosphorIcons';
import type { ConversationView } from '../types';
import { ConversationRow } from './ConversationRow';

jest.mock('phosphor-react-native', () =>
  jest.requireActual('../../../../__mocks__/phosphorIcons').mockPhosphor(),
);

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const blocked: ConversationView = {
  id: 'c-1',
  otherUser: { id: 'u-2', displayName: 'Laia' },
  lastMessage: { preview: 'Hola', sentAt: '2026-11-19T12:00:00Z', fromMe: false },
  unreadCount: 0,
  blockedByMe: true,
};

// TG-938: the common line weight of the icons is regular.
describe('ConversationRow, icon (TG-938)', () => {
  it('draws the «blocked» mark in regular weight, not bold', async () => {
    await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA}>
        <ConversationRow now={new Date('2026-11-19T15:00:00Z')} conversation={blocked} />
      </SafeAreaProvider>,
    );

    expect(weightOf('Prohibit')).toBe('regular');
  });
});
