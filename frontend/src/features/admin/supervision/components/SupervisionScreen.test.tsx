import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';

import { jsonResponse, problemResponse } from '../../../../../__mocks__/profile';
import { mockMetrics, supervisedEvent } from '../../../../../__mocks__/supervision';
import SupervisionRoute from '../../../../app/(admin)/panel/supervision';
import i18n from '../../../../shared/i18n';
import * as tokenStorage from '../../../auth/tokenStorage';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));

const FIRST = supervisedEvent();
const SECOND = supervisedEvent({
  id: '01a1bd9a-0000-7000-8000-000000000002',
  title: 'Eclipsi de Lluna',
  category: 'lunar',
  starts_at: '2026-11-20T21:00:00Z',
  subscriptions: 1,
  posts: 0,
  outings: 2,
});

type Route = (url: URL) => Promise<Response> | Response;

let queryClient: QueryClient;

function serve(routes: { metrics?: Route; events?: Route } = {}) {
  return jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = new URL((input as Request).url);
    if (url.pathname === '/api/admin/metrics') {
      return (routes.metrics ?? (() => jsonResponse(mockMetrics)))(url);
    }
    return (routes.events ?? (() => jsonResponse({ items: [FIRST], next_cursor: null })))(url);
  });
}

function eventCalls(spy: jest.SpyInstance): URL[] {
  return spy.mock.calls
    .map(([input]) => new URL((input as Request).url))
    .filter((url) => url.pathname === '/api/admin/events');
}

async function renderScreen() {
  return render(
    <QueryClientProvider client={queryClient}>
      <SupervisionRoute />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  jest
    .spyOn(tokenStorage, 'getTokens')
    .mockResolvedValue({ accessToken: 'acc-1', refreshToken: 'ref-1' });
});

afterEach(async () => {
  queryClient.clear();
  jest.restoreAllMocks();
  await act(async () => {
    await i18n.changeLanguage('ca');
  });
});

describe('SupervisionScreen (TG-79)', () => {
  it('has the heading of the section; the way back is in the bar of the panel (TG-905)', async () => {
    serve();
    await renderScreen();

    expect(screen.getByRole('header', { name: 'Supervisió' })).toBeOnTheScreen();
    expect(
      screen.queryByRole('button', { name: "Torna a l'inici del panell" }),
    ).not.toBeOnTheScreen();
  });

  it('criterion 3: shows the figures, each read together with its name', async () => {
    serve();
    await renderScreen();

    expect(await screen.findByLabelText('Usuaris: 1.234')).toBeOnTheScreen();
    expect(screen.getByLabelText('Actius avui: 87')).toBeOnTheScreen();
    expect(screen.getByLabelText('Actius els últims 7 dies: 310')).toBeOnTheScreen();
    expect(screen.getByText('Missatges de xat')).toBeOnTheScreen();
    // The tiles of a row show only the period: the metric is read with it (WCAG 1.3.1).
    expect(screen.getByLabelText('Missatges de xat, Últims 30 dies: 1.500')).toBeOnTheScreen();
    expect(screen.getByLabelText('Registres nous, Últims 7 dies: 12')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Últims 7 dies: 12')).not.toBeOnTheScreen();
    expect(screen.getByText(/S'actualitzen cada 5 minuts/)).toBeOnTheScreen();
  });

  it('criterion 2: lists the events with their category, date and counts', async () => {
    serve();
    await renderScreen();

    const row = await screen.findByText('Gemínides');
    expect(row).toBeOnTheScreen();
    // Criterion 2 asks for the dates (start and end) and the source.
    expect(screen.getByText(/^Pluja d'estels · .+ – .+ UTC · Catàleg propi$/)).toBeOnTheScreen();
    expect(
      screen.getByLabelText(/^Gemínides\. Pluja d'estels\. .+ – .+ UTC\. Catàleg propi\./),
    ).toBeOnTheScreen();
    expect(screen.getByText('4 subscripcions · 1 publicació · 0 sortides')).toBeOnTheScreen();
  });

  it('exposes the supervised events as a list of event rows', async () => {
    serve();
    await renderScreen();

    const list = await screen.findByLabelText("Llista d'esdeveniments");
    expect(list.props.accessibilityRole).toBe('list');
    expect(within(list).getByRole('listitem', { name: /Gemínides/ })).toBeOnTheScreen();
    expect(within(list).getAllByRole('listitem')).toHaveLength(1);
  });

  it('criterion 2: the category and period filters ask the API again', async () => {
    const spy = serve();
    await renderScreen();
    await screen.findByText('Gemínides');

    await fireEvent.press(screen.getByRole('radio', { name: 'Lluna' }));
    await screen.findByText('Gemínides');
    await fireEvent.press(screen.getByRole('radio', { name: 'Propers 30 dies' }));
    await screen.findByText('Gemínides');

    const last = eventCalls(spy).at(-1);
    expect(last?.searchParams.get('category')).toBe('lunar');
    expect(last?.searchParams.get('starts_from')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(last?.searchParams.get('starts_to')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(screen.getByRole('radio', { name: 'Lluna' })).toBeChecked();
  });

  it('criterion 2: loads the next page with the cursor of the API', async () => {
    const spy = serve({
      events: (url) =>
        url.searchParams.get('cursor') === 'next-1'
          ? jsonResponse({ items: [SECOND], next_cursor: null })
          : jsonResponse({ items: [FIRST], next_cursor: 'next-1' }),
    });
    await renderScreen();

    await fireEvent.press(await screen.findByRole('button', { name: "Carrega'n més" }));

    expect(await screen.findByText('Eclipsi de Lluna')).toBeOnTheScreen();
    expect(screen.getByText('Gemínides')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: "Carrega'n més" })).not.toBeOnTheScreen();
    expect(eventCalls(spy).at(-1)?.searchParams.get('cursor')).toBe('next-1');
  });

  it('criterion 5: says so when no event matches', async () => {
    serve({ events: () => jsonResponse({ items: [], next_cursor: null }) });
    await renderScreen();

    expect(
      await screen.findByText('No hi ha cap esdeveniment amb aquests filtres.'),
    ).toBeOnTheScreen();
  });

  it('criterion 5: a transient error of the metrics offers a retry that loads them', async () => {
    let failures = 2;
    serve({
      metrics: () =>
        failures-- > 0 ? problemResponse(503, 'DATABASE_UNAVAILABLE') : jsonResponse(mockMetrics),
    });
    await renderScreen();

    const retry = await screen.findByRole('button', { name: 'Torna-ho a provar' });
    expect(retry.props.accessibilityHint).toBe('Torna a carregar les mètriques');

    await fireEvent.press(retry);

    expect(await screen.findByLabelText('Usuaris: 1.234')).toBeOnTheScreen();
  });

  it('criterion 1: a 403 shows the message of its code, without retry', async () => {
    serve({
      metrics: () => problemResponse(403, 'INSUFFICIENT_ROLE'),
      events: () => problemResponse(403, 'INSUFFICIENT_ROLE'),
    });
    await renderScreen();

    const alerts = await screen.findAllByRole('alert');
    expect(alerts).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Torna-ho a provar' })).not.toBeOnTheScreen();
  });

  it('criterion 6: follows the language of the app', async () => {
    serve();
    await renderScreen();
    await screen.findByText('Gemínides');

    await act(async () => {
      await i18n.changeLanguage('en');
    });

    expect(screen.getByRole('header', { name: 'Supervision' })).toBeOnTheScreen();
    expect(screen.getByLabelText('Users: 1,234')).toBeOnTheScreen();
    expect(screen.getByText('4 subscriptions · 1 post · 0 outings')).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Published events' })).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'Next 90 days' })).toBeOnTheScreen();
  });

  it('criterion 4: announces how many events are shown, also when there are none', async () => {
    serve({
      events: (url) =>
        url.searchParams.get('category') === 'solar'
          ? jsonResponse({ items: [], next_cursor: null })
          : jsonResponse({ items: [FIRST, SECOND], next_cursor: null }),
    });
    await renderScreen();

    expect(await screen.findByText('Es mostren 2 esdeveniments.')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('radio', { name: 'Sol' }));

    expect(
      await screen.findByText('No hi ha cap esdeveniment amb aquests filtres.'),
    ).toBeOnTheScreen();
    expect(screen.queryByText(/Es mostren/)).not.toBeOnTheScreen();
  });

  it('criterion 5: a transient error of the first page of events offers a retry', async () => {
    let failures = 2;
    serve({
      events: () =>
        failures-- > 0
          ? problemResponse(503, 'DATABASE_UNAVAILABLE')
          : jsonResponse({ items: [FIRST], next_cursor: null }),
    });
    await renderScreen();

    const retry = await screen.findByRole('button', { name: 'Torna-ho a provar' });
    expect(retry.props.accessibilityHint).toBe('Torna a carregar els esdeveniments');

    await fireEvent.press(retry);

    expect(await screen.findByText('Gemínides')).toBeOnTheScreen();
  });

  it('criterion 5: if the next page fails, the events stay with the error and a retry', async () => {
    let failures = 2;
    serve({
      events: (url) => {
        if (url.searchParams.get('cursor') !== 'next-1') {
          return jsonResponse({ items: [FIRST], next_cursor: 'next-1' });
        }
        return failures-- > 0
          ? problemResponse(503, 'DATABASE_UNAVAILABLE')
          : jsonResponse({ items: [SECOND], next_cursor: null });
      },
    });
    await renderScreen();

    await fireEvent.press(await screen.findByRole('button', { name: "Carrega'n més" }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "El servei no està disponible ara mateix. Torna-ho a provar d'aquí a una estona.",
    );
    expect(screen.getByText('Gemínides')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Torna-ho a provar' }));

    expect(await screen.findByText('Eclipsi de Lluna')).toBeOnTheScreen();
    expect(screen.queryByRole('alert')).not.toBeOnTheScreen();
  });

  // Review of PR #199: a refetch of the first page (focus, reconnection) that fails keeps the
  // pages already shown and marks the query as failed; the list must say so and offer a retry.
  async function refetchEvents() {
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: ['admin', 'supervision', 'events'] });
    });
  }

  it('criterion 5: if a refetch fails, the events stay with the error and a retry', async () => {
    let calls = 0;
    serve({
      events: () => {
        calls += 1;
        if (calls === 1) return jsonResponse({ items: [FIRST], next_cursor: null });
        // The refetch and its single retry fail; the retry of the person loads the list.
        return calls <= 3
          ? problemResponse(503, 'DATABASE_UNAVAILABLE')
          : jsonResponse({ items: [FIRST, SECOND], next_cursor: null });
      },
    });
    await renderScreen();
    expect(await screen.findByText('Gemínides')).toBeOnTheScreen();

    await refetchEvents();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "El servei no està disponible ara mateix. Torna-ho a provar d'aquí a una estona.",
    );
    expect(screen.getByText('Gemínides')).toBeOnTheScreen();
    const retry = screen.getByRole('button', { name: 'Torna-ho a provar' });
    expect(retry.props.accessibilityHint).toBe('Torna a carregar els esdeveniments');

    await fireEvent.press(retry);

    expect(await screen.findByText('Eclipsi de Lluna')).toBeOnTheScreen();
    expect(screen.queryByRole('alert')).not.toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Torna-ho a provar' })).not.toBeOnTheScreen();
  });

  it('criterion 5: a refetch that fails for good keeps the events with the error, without retry', async () => {
    let calls = 0;
    serve({
      events: () => {
        calls += 1;
        return calls === 1
          ? jsonResponse({ items: [FIRST], next_cursor: null })
          : problemResponse(403, 'INSUFFICIENT_ROLE');
      },
    });
    await renderScreen();
    expect(await screen.findByText('Gemínides')).toBeOnTheScreen();

    await refetchEvents();

    expect(await screen.findByRole('alert')).toBeOnTheScreen();
    expect(screen.getByText('Gemínides')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Torna-ho a provar' })).not.toBeOnTheScreen();
  });

  it('criterion 2: an event that starts and ends at once shows one date, and the source', async () => {
    serve({
      events: () =>
        jsonResponse({
          items: [
            supervisedEvent({
              source: 'launch_library_2',
              starts_at: '2026-12-20T10:00:00Z',
              ends_at: '2026-12-20T10:00:00Z',
            }),
          ],
          next_cursor: null,
        }),
    });
    await renderScreen();

    const meta = await screen.findByText(/Launch Library 2$/);
    expect(meta.props.children).not.toContain(' – ');
  });

  it('criterion 2: a range inside the same minute keeps its end, with the seconds', async () => {
    serve({
      events: () =>
        jsonResponse({
          items: [
            supervisedEvent({
              starts_at: '2026-11-20T21:00:05Z',
              ends_at: '2026-11-20T21:00:45Z',
            }),
          ],
          next_cursor: null,
        }),
    });
    await renderScreen();

    expect(await screen.findByText(/21:00:05 – .+21:00:45 UTC/)).toBeOnTheScreen();
    expect(screen.getByLabelText(/21:00:05 – .+21:00:45 UTC\./)).toBeOnTheScreen();
  });
});
