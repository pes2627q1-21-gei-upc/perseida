import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react-native';

import { jsonResponse } from '../../../../__mocks__/apod';
import { STORY_EVENT_ID } from '../../../../__mocks__/stories';
import { weightOf } from '../../../../__mocks__/phosphorIcons';
import { saveTokens } from '../../auth/tokenStorage';
import { EventStories } from './EventStories';

jest.mock('phosphor-react-native', () =>
  jest.requireActual('../../../../__mocks__/phosphorIcons').mockPhosphor(),
);
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

afterEach(() => jest.restoreAllMocks());

// TG-938: the + of every «new» action has the same bold weight.
describe('EventStories, icon of the add bubble (TG-938)', () => {
  it('draws the + in bold', async () => {
    await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
    jest.spyOn(globalThis, 'fetch').mockImplementation(async () => jsonResponse({ stories: [] }));
    const client = new QueryClient();

    await render(
      <QueryClientProvider client={client}>
        <EventStories eventId={STORY_EVENT_ID} />
      </QueryClientProvider>,
    );

    expect(weightOf('Plus')).toBe('bold');
    client.clear();
  });
});
