import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { achievement, mockAchievements } from '../../../../__mocks__/achievements';
import { jsonResponse, problemResponse } from '../../../../__mocks__/profile';
import '../../../shared/i18n';
import * as tokenStorage from '../../auth/tokenStorage';
import { LockedAchievementsScreen } from './LockedAchievementsScreen';

const LOCKED = /^Insígnia bloquejada/;
const onBack = jest.fn();

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

let queryClient: QueryClient;

async function renderScreen() {
  return render(
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <QueryClientProvider client={queryClient}>
        <LockedAchievementsScreen onBack={onBack} />
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
}

function answerWith(body: unknown) {
  return jest.spyOn(globalThis, 'fetch').mockImplementation(async () => jsonResponse(body));
}

beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  jest
    .spyOn(tokenStorage, 'getTokens')
    .mockResolvedValue({ accessToken: 'acc-1', refreshToken: 'ref-1' });
});

afterEach(() => {
  queryClient.clear();
  jest.restoreAllMocks();
  onBack.mockClear();
});

describe('LockedAchievementsScreen (TG-861)', () => {
  it('shows only the locked badges, with their name', async () => {
    answerWith(mockAchievements);

    await renderScreen();

    expect(await screen.findByText('Lluna plena')).toBeOnTheScreen();
    expect(screen.getAllByLabelText(LOCKED)).toHaveLength(5);
    expect(screen.queryByText('Primera llum')).not.toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Insígnies bloquejades' })).toBeOnTheScreen();
  });

  it('goes back with the back button', async () => {
    answerWith(mockAchievements);
    await renderScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Torna' }));

    expect(onBack).toHaveBeenCalled();
  });

  it('says so when there is none left to unlock', async () => {
    answerWith([achievement({ code: 'primera_llum', unlocked: true })]);

    await renderScreen();

    expect(await screen.findByText('Ja tens totes les insígnies.')).toBeOnTheScreen();
  });

  it('shows the error with a retry button', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => problemResponse(503, 'DATABASE_UNAVAILABLE'));

    await renderScreen();

    expect(await screen.findByRole('button', { name: 'Torna-ho a provar' })).toBeOnTheScreen();
  });

  it('asks again when retry is pressed', async () => {
    const fetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => problemResponse(503, 'DATABASE_UNAVAILABLE'));
    await renderScreen();
    const retry = await screen.findByRole('button', { name: 'Torna-ho a provar' });
    fetchSpy.mockImplementation(async () => jsonResponse(mockAchievements));

    await fireEvent.press(retry);

    expect(await screen.findByText('Lluna plena')).toBeOnTheScreen();
  });

  it('offers no retry when the error cannot be retried', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => problemResponse(403, 'FORBIDDEN'));

    await renderScreen();

    expect(await screen.findByRole('alert')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Torna-ho a provar' })).not.toBeOnTheScreen();
  });
});
