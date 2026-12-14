import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import {
  CHALLENGE_ID,
  complete,
  expired,
  ME,
  outcome,
  round,
  toPlay,
  waiting,
} from '../../../../__mocks__/minigame';
import MinigameRoute from '../../../app/(app)/minigame/[challengeId]';
import i18n from '../../../shared/i18n';
import { currentUserKeys } from '../../auth/hooks/useCurrentUser';
import { clearTokens, saveTokens } from '../../auth/tokenStorage';

const mockRouter = { back: jest.fn(), canGoBack: jest.fn(() => true), replace: jest.fn() };
const mockParams: { challengeId: string; name?: string } = { challengeId: '', name: 'Laia' };
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mockParams,
  useIsFocused: () => true,
}));

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

type Route = (request: Request) => Promise<Response> | Response;
interface Routes {
  challenge: Route[];
  round?: Route[];
  answers?: Route[];
}

/** Answers the three minigame endpoints; each queue gives its handlers in order, the last stays. */
function mockApi(routes: Routes) {
  return jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const request = input as Request;
    let queue = routes.challenge;
    if (request.url.includes('/round')) queue = routes.round ?? [];
    else if (request.url.includes('/answers')) queue = routes.answers ?? [];
    const handler = queue.length > 1 ? queue.shift()! : queue[0];
    return handler(request);
  });
}

async function bodiesTo(spy: jest.SpyInstance, path: string): Promise<unknown[]> {
  return Promise.all(
    spy.mock.calls
      .map(([input]) => input as Request)
      .filter((request) => request.url.includes(path))
      .map((request) => request.clone().json()),
  );
}

let client: QueryClient;

async function renderScreen() {
  return render(
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <QueryClientProvider client={client}>
        <MinigameRoute />
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
}

/** Answers every question with the first option and sends them. */
async function playAll() {
  for (let question = 1; question <= 10; question += 1) {
    await fireEvent.press(screen.getByRole('radio', { name: `A${question}` }));
    const label = question === 10 ? 'Envia les respostes' : 'Següent';
    await fireEvent.press(screen.getByRole('button', { name: label }));
  }
}

beforeEach(async () => {
  mockParams.challengeId = CHALLENGE_ID;
  mockParams.name = 'Laia';
  client = new QueryClient({
    defaultOptions: { queries: { retryDelay: 0 }, mutations: { gcTime: Infinity } },
  });
  client.setQueryData(currentUserKeys.me(), { id: ME });
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  await i18n.changeLanguage('ca');
});

afterEach(async () => {
  client.clear();
  await clearTokens();
  jest.useRealTimers();
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

describe('Minigame screen (TG-97)', () => {
  it('shows the rules and starts a round without time limit when the person asks for it', async () => {
    const spy = mockApi({
      challenge: [() => jsonResponse(toPlay)],
      round: [() => jsonResponse(round(null))],
    });
    await renderScreen();

    expect(
      await screen.findByText("10 preguntes d'astronomia. Qui n'encerti més, guanya."),
    ).toBeTruthy();
    expect(screen.getByText('Tens 1 minut per respondre-les totes.')).toBeTruthy();

    await fireEvent(
      screen.getByRole('switch', { name: 'Juga sense límit de temps' }),
      'valueChange',
      true,
    );
    expect(screen.getByText('Jugaràs sense compte enrere.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Comença' }));

    expect(await screen.findByText('Pregunta 1?')).toBeTruthy();
    expect(screen.getByText('Sense límit de temps')).toBeTruthy();
    expect(screen.getByText('Pregunta 1 de 10')).toBeTruthy();
    expect(await bodiesTo(spy, '/round')).toEqual([{ untimed: true }]);
    expect((spy.mock.calls.at(-1)![0] as Request).url).toContain('lang=ca');
  });

  it('goes question by question, only once an option is chosen, and sends all the answers', async () => {
    const spy = mockApi({
      challenge: [() => jsonResponse(toPlay), () => jsonResponse(waiting)],
      round: [() => jsonResponse(round(null))],
      answers: [() => jsonResponse(outcome)],
    });
    await renderScreen();
    await fireEvent.press(await screen.findByRole('button', { name: 'Comença' }));
    await screen.findByText('Pregunta 1?');

    expect(screen.getByRole('button', { name: 'Següent' })).toBeDisabled();
    await fireEvent.press(screen.getByRole('radio', { name: 'C1' }));
    expect(screen.getByRole('radio', { name: 'C1' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'A1' })).not.toBeChecked();
    // jest-expo already mocks it: spying on it keeps the calls of earlier tests.
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    announce.mockClear();
    await playAll();

    expect(await screen.findByText('Has encertat 7 de 10')).toBeTruthy();
    expect(screen.getByText('Nou rècord personal!')).toBeTruthy();
    // Read out on iOS too (WCAG 4.1.3); Android reads the live region.
    expect(announce).toHaveBeenCalledWith('Has encertat 7 de 10. Nou rècord personal!');
    expect(screen.getByText('Quan Laia jugui, veuràs el resultat aquí i al xat.')).toBeTruthy();
    expect(await bodiesTo(spy, '/answers')).toEqual([{ answers: Array(10).fill(0) }]);
  });

  it('shows the result at once when the other had already played', async () => {
    mockApi({
      challenge: [() => jsonResponse(toPlay), () => jsonResponse(complete)],
      round: [() => jsonResponse(round(null))],
      answers: [
        () =>
          jsonResponse({
            ...outcome,
            record_beaten: false,
            best_score: 9,
            result: complete.result,
          }),
      ],
    });
    await renderScreen();
    await fireEvent.press(await screen.findByRole('button', { name: 'Comença' }));
    await screen.findByText('Pregunta 1?');
    await playAll();

    expect(await screen.findByText('Has guanyat!')).toBeTruthy();
    expect(screen.getByText('El teu rècord: 9 de 10')).toBeTruthy();
    expect(screen.queryByText('Quan Laia jugui, veuràs el resultat aquí i al xat.')).toBeNull();
  });

  it('keeps the answers after a failed send and sends them again', async () => {
    const spy = mockApi({
      challenge: [() => jsonResponse(toPlay)],
      round: [() => jsonResponse(round(null))],
      answers: [
        () => Promise.reject(new TypeError('Network request failed')),
        () => jsonResponse(outcome),
      ],
    });
    await renderScreen();
    await fireEvent.press(await screen.findByRole('button', { name: 'Comença' }));
    await screen.findByText('Pregunta 1?');
    await playAll();

    await fireEvent.press(await screen.findByRole('button', { name: 'Torna a enviar' }));

    expect(await screen.findByText('Has encertat 7 de 10')).toBeTruthy();
    const sent = await bodiesTo(spy, '/answers');
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual(sent[0]);
  });

  it('reads the challenge again when it was already played elsewhere', async () => {
    mockApi({
      challenge: [() => jsonResponse(toPlay), () => jsonResponse(waiting)],
      round: [() => problemResponse(409, 'MINIGAME_ALREADY_PLAYED')],
    });
    await renderScreen();
    await fireEvent.press(await screen.findByRole('button', { name: 'Comença' }));

    expect(
      await screen.findByText(
        'Has fet 6 de 10. Quan Laia jugui, veuràs el resultat aquí i al xat.',
      ),
    ).toBeTruthy();
  });

  it('shows who won, the scores and who played without a time limit', async () => {
    mockApi({ challenge: [() => jsonResponse(complete)] });
    await renderScreen();

    expect(await screen.findByText('Has guanyat!')).toBeTruthy();
    expect(screen.getByText('Tu 7 de 10 · Laia 5 de 10')).toBeTruthy();
    expect(screen.getByText('Laia ha jugat sense límit de temps.')).toBeTruthy();
  });

  it('says who won when the other got more right', async () => {
    const lost = { ...complete, result: { ...complete.result, winner_id: complete.challenger_id } };
    mockApi({ challenge: [() => jsonResponse(lost)] });
    await renderScreen();

    expect(await screen.findByText('Ha guanyat Laia')).toBeTruthy();
  });

  it('says it is a draw when nobody won', async () => {
    const draw = {
      ...complete,
      result: { ...complete.result, challenger_score: 7, winner_id: null },
    };
    mockApi({ challenge: [() => jsonResponse(draw)] });
    await renderScreen();

    expect(await screen.findByText('Empat!')).toBeTruthy();
    expect(screen.getByText('Tu 7 de 10 · Laia 7 de 10')).toBeTruthy();
  });

  it('says the answers arrived too late, without counting them in the app, nor a record', async () => {
    mockApi({
      challenge: [() => jsonResponse(toPlay), () => jsonResponse(waiting)],
      round: [() => jsonResponse(round(null))],
      answers: [
        () =>
          jsonResponse({
            ...outcome,
            score: 0,
            timed_out: true,
            best_score: null,
            record_beaten: false,
          }),
      ],
    });
    await renderScreen();
    await fireEvent.press(await screen.findByRole('button', { name: 'Comença' }));
    await screen.findByText('Pregunta 1?');
    await playAll();

    expect(
      await screen.findByText('Les respostes han arribat fora de temps i la partida compta 0.'),
    ).toBeTruthy();
    expect(screen.queryByText(/El teu rècord/)).toBeNull();
  });

  it('asks again once after a transient error and then lets the person retry', async () => {
    const spy = mockApi({
      challenge: [
        () => problemResponse(503, 'DATABASE_UNAVAILABLE'),
        () => problemResponse(503, 'DATABASE_UNAVAILABLE'),
        () => jsonResponse(toPlay),
      ],
    });
    await renderScreen();

    await fireEvent.press(await screen.findByRole('button', { name: 'Torna-ho a provar' }));

    expect(await screen.findByRole('button', { name: 'Comença' })).toBeTruthy();
    expect(spy).toHaveBeenCalledTimes(3);
  });

  it('says when the challenge expired', async () => {
    mockApi({ challenge: [() => jsonResponse(expired)] });
    await renderScreen();

    expect(
      await screen.findByText('Aquest repte ha caducat abans que hi juguéssiu tots dos.'),
    ).toBeTruthy();
  });

  it('names the other player in general words when the screen opens from a link', async () => {
    mockParams.name = undefined;
    mockApi({ challenge: [() => jsonResponse(waiting)] });
    await renderScreen();

    expect(
      await screen.findByText(
        "Has fet 6 de 10. Quan l'altra persona jugui, veuràs el resultat aquí i al xat.",
      ),
    ).toBeTruthy();
  });

  it('shows why a challenge cannot be opened, with no retry for a final error', async () => {
    mockApi({ challenge: [() => problemResponse(404, 'MINIGAME_CHALLENGE_NOT_FOUND')] });
    await renderScreen();

    expect(await screen.findByText('Aquest repte no existeix.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Torna-ho a provar' })).toBeNull();
  });

  it('goes back to the chat from the top bar and after playing', async () => {
    mockApi({ challenge: [() => jsonResponse(complete)] });
    await renderScreen();

    await fireEvent.press(await screen.findByRole('button', { name: 'Torna al xat' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Torna' }));

    expect(mockRouter.back).toHaveBeenCalledTimes(2);
  });

  it('opened from a link with nowhere to go back, goes to the conversations', async () => {
    mockRouter.canGoBack.mockReturnValueOnce(false);
    mockApi({ challenge: [() => jsonResponse(complete)] });
    await renderScreen();

    await fireEvent.press(await screen.findByRole('button', { name: 'Torna al xat' }));

    expect(mockRouter.replace).toHaveBeenCalledWith('/chat/direct');
  });
  // Last: its fake timers must not reach the other tests (Stryker runs them in one go).
  it('sends what is answered when the minute is over', async () => {
    const start = Date.parse('2026-12-09T10:00:00Z');
    jest.useFakeTimers({ now: start, advanceTimers: true });
    const spy = mockApi({
      challenge: [() => jsonResponse(toPlay)],
      round: [() => jsonResponse(round('2026-12-09T10:01:00Z'))],
      answers: [() => jsonResponse({ ...outcome, score: 0, timed_out: false })],
    });
    await renderScreen();
    await fireEvent.press(await screen.findByRole('button', { name: 'Comença' }));
    await screen.findByText('Pregunta 1?');

    expect(screen.getByLabelText(/Queden \d+ segons/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('radio', { name: 'B1' }));
    await act(async () => {
      jest.advanceTimersByTime(61_000);
    });

    await waitFor(async () =>
      expect(await bodiesTo(spy, '/answers')).toEqual([
        { answers: [1, null, null, null, null, null, null, null, null, null] },
      ]),
    );
    expect(await screen.findByText('Has encertat 0 de 10')).toBeTruthy();
  });

  it('counts down from the seconds the server gave, not from the clock of the phone', async () => {
    // Review of PR #285: this phone is two hours behind the server.
    jest.useFakeTimers({ now: Date.parse('2026-12-09T08:00:00Z'), advanceTimers: true });
    mockApi({
      challenge: [() => jsonResponse(toPlay)],
      round: [() => jsonResponse({ ...round('2026-12-09T10:01:00Z'), seconds_left: 45 })],
    });
    await renderScreen();
    // La primera passada d'Stryker corre tots els tests en paral·lel i més lent que en local:
    // el 1 s per defecte de findByRole no n'hi ha prou per al botó (flaky a la CI de la #311).
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Comença' }, { timeout: 5000 }),
    );
    await screen.findByText('Pregunta 1?');

    expect(screen.getByLabelText('Queden 45 segons')).toBeTruthy();
  });
});
