import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { AccessibilityInfo, StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { jsonResponse, problemResponse } from '../../../../__mocks__/apod';
import { deferredResponse, pendingResponses } from '../../../../__mocks__/pendingResponses';
import { makeReport, makeReportPage } from '../../../../__mocks__/reports';
import { touch } from '../../../shared/theme';
import { saveTokens } from '../../auth/tokenStorage';
import { formatEventDateTime } from '../../events/formatEvent';
import { ReportsQueue } from './ReportsQueue';

// SecureStore is native: an in-memory store stands in for the device keychain.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 1280, height: 800 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const QUEUE_PATH = '/api/admin/reports';
// The resolve buttons start with their visible label; the rest of the name says which report.
const REVIEWED = /^Revisada\b/;
const DISMISSED = /^Descartada\b/;

let client: QueryClient;
const pending = pendingResponses();

interface Call {
  method: string;
  url: URL;
  body: unknown;
}

/** Records every request to the API and answers it with `respond`. */
function mockApi(respond: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const text = await request.text();
    const call = {
      method: request.method,
      url: new URL(request.url),
      body: text ? JSON.parse(text) : undefined,
    };
    calls.push(call);
    return respond(call);
  });
  return calls;
}

const listCalls = (calls: Call[]) => calls.filter((call) => call.method === 'GET');
const patchCalls = (calls: Call[]) => calls.filter((call) => call.method === 'PATCH');

async function renderQueue() {
  return render(
    <QueryClientProvider client={client}>
      <SafeAreaProvider initialMetrics={SAFE_AREA}>
        <ReportsQueue />
      </SafeAreaProvider>
    </QueryClientProvider>,
  );
}

beforeEach(async () => {
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
});

afterEach(async () => {
  await pending.release();
  client.clear();
  jest.restoreAllMocks();
});

describe('ReportsQueue states (TG-80 criteri 5)', () => {
  it('shows a loading state while the reports arrive', async () => {
    mockApi(() => pending.neverAnswered());
    await renderQueue();

    expect(screen.getByLabelText('Carregant les denúncies')).toBeTruthy();
    expect(screen.queryByText('No hi ha denúncies amb aquests filtres.')).toBeNull();
  });

  it('says so when there are no reports with the filters', async () => {
    mockApi(() => jsonResponse(makeReportPage([])));
    await renderQueue();

    expect(await screen.findByText('No hi ha denúncies amb aquests filtres.')).toBeTruthy();
    expect(screen.queryByTestId('report-row')).toBeNull();
  });

  it('shows a transient error with a retry that loads the reports again', async () => {
    let fail = true;
    mockApi(() =>
      fail ? problemResponse(503, 'INTERNAL_ERROR') : jsonResponse(makeReportPage([makeReport(1)])),
    );
    await renderQueue();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Alguna cosa ha anat malament. Torna-ho a provar.',
    );
    expect(screen.getByRole('button', { name: 'Torna-ho a provar' }).props.accessibilityHint).toBe(
      'Torna a carregar les denúncies',
    );
    fail = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Torna-ho a provar' }));

    expect(await screen.findByText(/Contingut denunciat 1/)).toBeTruthy();
  });

  it('shows a final error with its message and no retry', async () => {
    mockApi(() => problemResponse(403, 'INSUFFICIENT_ROLE'));
    await renderQueue();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'El teu rol no permet fer aquesta acció.',
    );
    expect(screen.queryByRole('button', { name: 'Torna-ho a provar' })).toBeNull();
  });
});

describe('ReportsQueue list (TG-80 criteri 5)', () => {
  it('asks for the pending reports of every type by default, as the selected filters', async () => {
    const calls = mockApi(() => jsonResponse(makeReportPage([makeReport(1)])));
    await renderQueue();
    await screen.findByText(/Contingut denunciat 1/);

    expect(listCalls(calls)[0]?.url.pathname).toBe(QUEUE_PATH);
    expect(listCalls(calls)[0]?.url.searchParams.get('status')).toBe('pending');
    expect(listCalls(calls)[0]?.url.searchParams.has('content_type')).toBe(false);
    expect(screen.getByRole('radio', { name: 'Pendents', checked: true })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Revisades', checked: false })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Descartades', checked: false })).toBeTruthy();
    // No type chosen is every type: no chip is selected and there is no «Totes» chip.
    expect(screen.queryByRole('checkbox', { name: 'Totes' })).toBeNull();
    for (const name of ["Xat d'esdeveniment", 'Missatge directe', 'Sortida', 'Publicació']) {
      expect(screen.getByRole('checkbox', { name, checked: false })).toBeTruthy();
    }
  });

  it('names the filters and the list for screen readers', async () => {
    mockApi(() => jsonResponse(makeReportPage([makeReport(1)])));
    await renderQueue();
    await screen.findByText(/Contingut denunciat 1/);

    expect(screen.getByLabelText('Estat de les denúncies').props.accessibilityRole).toBe(
      'radiogroup',
    );
    expect(screen.getByLabelText('Llista de denúncies').props.accessibilityRole).toBe('list');
  });

  it('groups the type chips under the name «Tipus de contingut» (WCAG 1.3.1)', async () => {
    mockApi(() => jsonResponse(makeReportPage([makeReport(1)])));
    await renderQueue();
    await screen.findByText(/Contingut denunciat 1/);

    const group = screen.getByLabelText('Tipus de contingut');

    expect(group.props.accessibilityRole).toBe('group');
    expect(within(group).getAllByRole('checkbox')).toHaveLength(4);
  });

  it('shows in each row the type, the reason, the details, the excerpt and the date', async () => {
    const report = makeReport(1, {
      content_type: 'outing',
      reason: 'harassment',
      details: 'Insisteix cada dia',
      content_excerpt: 'Sortida a la muntanya',
    });
    mockApi(() => jsonResponse(makeReportPage([report])));
    await renderQueue();

    const row = (await screen.findAllByTestId('report-row'))[0];
    expect(row).toHaveTextContent('Sortida', { exact: false });
    expect(row).toHaveTextContent('Assetjament', { exact: false });
    expect(row).toHaveTextContent('Insisteix cada dia', { exact: false });
    expect(row).toHaveTextContent('Sortida a la muntanya', { exact: false });
    expect(row).toHaveTextContent(formatEventDateTime(report.created_at, 'ca'), { exact: false });
  });

  it('shows the image of the reported post, with a text alternative (TG-741)', async () => {
    const report = makeReport(1, {
      content_excerpt: 'Foto sospitosa',
      content_image_url: '/media/posts/abc.jpg',
    });
    mockApi(() => jsonResponse(makeReportPage([report])));
    await renderQueue();

    const row = (await screen.findAllByTestId('report-row'))[0];
    const image = within(row).getByLabelText('Imatge de la publicació denunciada');
    expect(image.props.source).toEqual({ uri: expect.stringMatching(/\/media\/posts\/abc\.jpg$/) });
  });

  it('shows no image when the reported content has none (TG-741)', async () => {
    mockApi(() => jsonResponse(makeReportPage([makeReport(1)])));
    await renderQueue();

    const row = (await screen.findAllByTestId('report-row'))[0];
    expect(within(row).queryByLabelText('Imatge de la publicació denunciada')).toBeNull();
  });

  it('never loads an image outside /media/ (TG-741)', async () => {
    const report = makeReport(1, { content_image_url: 'https://exemple.com/x.jpg' });
    mockApi(() => jsonResponse(makeReportPage([report])));
    await renderQueue();

    const row = (await screen.findAllByTestId('report-row'))[0];
    expect(within(row).queryByLabelText('Imatge de la publicació denunciada')).toBeNull();
  });

  it('labels the comment of the reporter, so it is told apart from the excerpt without colour (WCAG 1.4.1)', async () => {
    const report = makeReport(1, {
      details: 'Insisteix cada dia',
      content_excerpt: 'Sortida a la muntanya',
    });
    mockApi(() => jsonResponse(makeReportPage([report])));
    await renderQueue();

    const row = (await screen.findAllByTestId('report-row'))[0]!;

    expect(within(row).getByText('Comentari del denunciant: Insisteix cada dia')).toBeTruthy();
    // The excerpt is the reported text itself: it carries no label.
    expect(within(row).getByText('Sortida a la muntanya')).toBeTruthy();
  });

  it('has no label of the comment when the reporter gave none', async () => {
    mockApi(() => jsonResponse(makeReportPage([makeReport(1, { details: null })])));
    await renderQueue();

    const row = (await screen.findAllByTestId('report-row'))[0]!;

    expect(within(row).queryByText(/Comentari del denunciant/)).toBeNull();
  });

  it('shows no details when the reporter gave none', async () => {
    mockApi(() => jsonResponse(makeReportPage([makeReport(1, { details: null })])));
    await renderQueue();

    const row = (await screen.findAllByTestId('report-row'))[0];
    expect(row).not.toHaveTextContent('null', { exact: false });
    expect(row).toHaveTextContent('Contingut denunciat 1', { exact: false });
  });

  it('keeps the order of the API, oldest first', async () => {
    mockApi(() => jsonResponse(makeReportPage([makeReport(1), makeReport(2), makeReport(3)])));
    await renderQueue();

    const rows = await screen.findAllByTestId('report-row');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('Contingut denunciat 1', { exact: false });
    expect(rows[2]).toHaveTextContent('Contingut denunciat 3', { exact: false });
  });
});

describe('ReportsQueue filters (TG-80 criteri 5)', () => {
  it('asks for the reports of another status and shows them without resolve buttons', async () => {
    const calls = mockApi(({ url }) =>
      jsonResponse(
        makeReportPage(
          url.searchParams.get('status') === 'reviewed'
            ? [makeReport(7, { status: 'reviewed', content_excerpt: 'Ja revisat' })]
            : [makeReport(1)],
        ),
      ),
    );
    await renderQueue();
    await screen.findByText(/Contingut denunciat 1/);

    await fireEvent.press(screen.getByRole('radio', { name: 'Revisades' }));

    expect(await screen.findByText(/Ja revisat/)).toBeTruthy();
    expect(listCalls(calls).at(-1)?.url.searchParams.get('status')).toBe('reviewed');
    expect(listCalls(calls).at(-1)?.url.searchParams.has('cursor')).toBe(false);
    expect(screen.getByRole('radio', { name: 'Revisades', checked: true })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Pendents', checked: false })).toBeTruthy();
    expect(screen.queryByText(/Contingut denunciat 1/)).toBeNull();
    expect(screen.queryByRole('button', { name: REVIEWED })).toBeNull();
    expect(screen.queryByRole('button', { name: DISMISSED })).toBeNull();
  });

  it('has no resolve buttons on the dismissed reports either', async () => {
    mockApi(() => jsonResponse(makeReportPage([makeReport(1, { status: 'dismissed' })])));
    await renderQueue();
    await screen.findByText(/Contingut denunciat 1/);

    await fireEvent.press(screen.getByRole('radio', { name: 'Descartades' }));

    await waitFor(() =>
      expect(screen.getByRole('radio', { name: 'Descartades', checked: true })).toBeTruthy(),
    );
    expect(screen.queryByRole('button', { name: REVIEWED })).toBeNull();
    expect(screen.queryByRole('button', { name: DISMISSED })).toBeNull();
  });

  it('selects one type at a time: choosing another chip moves the filter to it', async () => {
    const calls = mockApi(() => jsonResponse(makeReportPage([makeReport(1)])));
    await renderQueue();
    await screen.findByText(/Contingut denunciat 1/);

    await fireEvent.press(screen.getByRole('checkbox', { name: 'Sortida' }));
    await waitFor(() => expect(listCalls(calls)).toHaveLength(2));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Publicació' }));

    await waitFor(() => expect(listCalls(calls)).toHaveLength(3));
    expect(listCalls(calls)[2]?.url.searchParams.get('content_type')).toBe('post');
    expect(screen.getByRole('checkbox', { name: 'Publicació', checked: true })).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Sortida', checked: false })).toBeTruthy();
  });

  it('filters by type, keeps the status and goes back to every type by pressing the chip again', async () => {
    const calls = mockApi(() => jsonResponse(makeReportPage([makeReport(1)])));
    await renderQueue();
    await screen.findByText(/Contingut denunciat 1/);

    await fireEvent.press(screen.getByRole('radio', { name: 'Revisades' }));
    await waitFor(() => expect(listCalls(calls)).toHaveLength(2));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Missatge directe' }));

    await waitFor(() => expect(listCalls(calls)).toHaveLength(3));
    const filtered = listCalls(calls)[2]?.url.searchParams;
    expect(filtered?.get('status')).toBe('reviewed');
    expect(filtered?.get('content_type')).toBe('direct_message');
    expect(screen.getByRole('checkbox', { name: 'Missatge directe', checked: true })).toBeTruthy();

    await fireEvent.press(screen.getByRole('checkbox', { name: 'Missatge directe' }));

    await waitFor(() => expect(listCalls(calls)).toHaveLength(4));
    expect(listCalls(calls)[3]?.url.searchParams.get('status')).toBe('reviewed');
    expect(listCalls(calls)[3]?.url.searchParams.has('content_type')).toBe(false);
    expect(screen.getByRole('checkbox', { name: 'Missatge directe', checked: false })).toBeTruthy();
  });

  it.each([
    ["Xat d'esdeveniment", 'chat_message'],
    ['Missatge directe', 'direct_message'],
    ['Sortida', 'outing'],
    ['Publicació', 'post'],
  ])('offers the type «%s» as the filter %s', async (name, contentType) => {
    const calls = mockApi(() => jsonResponse(makeReportPage([makeReport(1)])));
    await renderQueue();
    await screen.findByText(/Contingut denunciat 1/);

    await fireEvent.press(screen.getByRole('checkbox', { name }));

    await waitFor(() => expect(listCalls(calls)).toHaveLength(2));
    expect(listCalls(calls)[1]?.url.searchParams.get('content_type')).toBe(contentType);
  });
});

describe('ReportsQueue pagination (TG-80 criteri 5)', () => {
  it('loads the next page with the cursor and adds its rows to the list', async () => {
    const calls = mockApi(({ url }) =>
      url.searchParams.get('cursor') === 'c1'
        ? jsonResponse(makeReportPage([makeReport(2)], null))
        : jsonResponse(makeReportPage([makeReport(1)], 'c1')),
    );
    await renderQueue();

    await fireEvent.press(await screen.findByRole('button', { name: "Carrega'n més" }));

    expect(await screen.findByText(/Contingut denunciat 2/)).toBeTruthy();
    expect(screen.getByText(/Contingut denunciat 1/)).toBeTruthy();
    expect(listCalls(calls)[1]?.url.searchParams.get('cursor')).toBe('c1');
    expect(listCalls(calls)[1]?.url.searchParams.get('status')).toBe('pending');
    await waitFor(() => expect(screen.queryByRole('button', { name: "Carrega'n més" })).toBeNull());
  });

  it("does not offer «Carrega'n més» when there is no next page", async () => {
    mockApi(() => jsonResponse(makeReportPage([makeReport(1)], null)));
    await renderQueue();
    await screen.findByText(/Contingut denunciat 1/);

    expect(screen.queryByRole('button', { name: "Carrega'n més" })).toBeNull();
  });
});

describe('ReportsQueue resolve (TG-80 criteri 6)', () => {
  /** A queue that drops the report from the pending ones once it is resolved. */
  function queueThatResolves(
    reports = [makeReport(1), makeReport(2)],
    failWith?: { status: number; code: string },
  ) {
    let remaining = reports;
    return mockApi(({ method, url }) => {
      if (method === 'PATCH') {
        if (failWith) return problemResponse(failWith.status, failWith.code);
        const id = url.pathname.split('/').pop();
        const done = remaining.find((report) => report.id === id);
        remaining = remaining.filter((report) => report.id !== id);
        return jsonResponse({ ...done, status: 'reviewed' });
      }
      return jsonResponse(makeReportPage(remaining));
    });
  }

  it('gives every pending row the buttons «Revisada» and «Descartada»', async () => {
    queueThatResolves();
    await renderQueue();

    const rows = await screen.findAllByTestId('report-row');
    for (const row of rows) {
      expect(within(row).getByRole('button', { name: REVIEWED })).toBeTruthy();
      expect(within(row).getByRole('button', { name: DISMISSED })).toBeTruthy();
    }
  });

  it.each([
    [REVIEWED, 'reviewed'],
    [DISMISSED, 'dismissed'],
  ])('«%s» sends %s and the row leaves the pending view', async (name, status) => {
    const calls = queueThatResolves();
    await renderQueue();
    const rows = await screen.findAllByTestId('report-row');

    await fireEvent.press(within(rows[0]!).getByRole('button', { name }));

    await waitFor(() => expect(screen.queryByText(/Contingut denunciat 1/)).toBeNull());
    expect(patchCalls(calls)).toHaveLength(1);
    expect(patchCalls(calls)[0]?.url.pathname).toBe(`${QUEUE_PATH}/${makeReport(1).id}`);
    expect(patchCalls(calls)[0]?.body).toEqual({ status });
    expect(screen.getByText(/Contingut denunciat 2/)).toBeTruthy();
    expect(screen.getAllByTestId('report-row')).toHaveLength(1);
  });

  it('resolves the report of the row where the button is pressed, not another one', async () => {
    const calls = queueThatResolves();
    await renderQueue();
    const rows = await screen.findAllByTestId('report-row');

    await fireEvent.press(within(rows[1]!).getByRole('button', { name: REVIEWED }));

    await waitFor(() => expect(screen.queryByText(/Contingut denunciat 2/)).toBeNull());
    expect(patchCalls(calls)[0]?.url.pathname).toBe(`${QUEUE_PATH}/${makeReport(2).id}`);
    expect(screen.getByText(/Contingut denunciat 1/)).toBeTruthy();
  });

  // The context goes in the accessible name, not in a hint: react-native-web drops
  // accessibilityHint, and on the web panel every button was just «Revisada» (WCAG 2.4.6, 2.5.3).
  it('names each resolve button after its visible label and the report it is for', async () => {
    queueThatResolves([
      makeReport(1, { content_type: 'outing', reason: 'harassment' }),
      makeReport(2, { content_type: 'post', reason: 'spam' }),
    ]);
    await renderQueue();
    const rows = await screen.findAllByTestId('report-row');

    const button = (row: number, name: string) => within(rows[row]!).getByRole('button', { name });

    expect(button(0, 'Revisada: denúncia de Sortida per Assetjament')).toBeTruthy();
    expect(button(0, 'Descartada: denúncia de Sortida per Assetjament')).toBeTruthy();
    expect(button(1, 'Revisada: denúncia de Publicació per Brossa')).toBeTruthy();
    expect(button(1, 'Descartada: denúncia de Publicació per Brossa')).toBeTruthy();
    expect(within(rows[0]!).getByText('Revisada')).toBeTruthy();
  });

  it('keeps every resolve button busy while a report is being resolved, and frees them afterwards', async () => {
    const patch = deferredResponse();
    let remaining = [makeReport(1), makeReport(2)];
    mockApi(({ method }) => {
      if (method === 'PATCH') {
        remaining = remaining.slice(1);
        return patch.response;
      }
      return jsonResponse(makeReportPage(remaining));
    });
    await renderQueue();
    const rows = await screen.findAllByTestId('report-row');

    await fireEvent.press(within(rows[0]!).getByRole('button', { name: REVIEWED }));

    // One resolution at a time: also the buttons of the other row wait.
    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: REVIEWED, busy: true })).toHaveLength(2);
    });
    expect(screen.getAllByRole('button', { name: DISMISSED, busy: true })).toHaveLength(2);
    for (const button of screen.getAllByRole('button', { name: /^(Revisada|Descartada)\b/ })) {
      expect(button).toBeDisabled();
    }

    patch.answer(jsonResponse({ ...makeReport(1), status: 'reviewed' }));

    await waitFor(() => expect(screen.queryByText(/Contingut denunciat 1/)).toBeNull());
    await waitFor(() => {
      expect(screen.getByRole('button', { name: REVIEWED, busy: false })).toBeTruthy();
    });
    expect(screen.getByRole('button', { name: DISMISSED, busy: false })).toBeTruthy();
  });

  it.each([
    [REVIEWED, 'Denúncia marcada com a revisada.'],
    [DISMISSED, 'Denúncia marcada com a descartada.'],
  ])('«%s» announces the result in a polite live region (WCAG 4.1.3)', async (name, text) => {
    queueThatResolves();
    await renderQueue();
    const rows = await screen.findAllByTestId('report-row');
    expect(screen.queryByText(/Denúncia marcada com a/)).toBeNull();

    await fireEvent.press(within(rows[0]!).getByRole('button', { name }));

    const message = await screen.findByText(text);
    expect(message).toHaveProp('accessibilityLiveRegion', 'polite');
  });

  it('does not announce a resolution that failed: the error is told instead', async () => {
    queueThatResolves(undefined, { status: 409, code: 'REPORT_ALREADY_RESOLVED' });
    await renderQueue();
    const rows = await screen.findAllByTestId('report-row');

    await fireEvent.press(within(rows[0]!).getByRole('button', { name: REVIEWED }));

    await screen.findByRole('alert');
    expect(screen.queryByText(/Denúncia marcada com a/)).toBeNull();
  });

  it.each([
    ['status', () => screen.getByRole('radio', { name: 'Revisades' })],
    ['type', () => screen.getByRole('checkbox', { name: 'Sortida' })],
  ])('drops the announcement when the %s filter changes', async (_filter, control) => {
    queueThatResolves();
    await renderQueue();
    const rows = await screen.findAllByTestId('report-row');
    await fireEvent.press(within(rows[0]!).getByRole('button', { name: REVIEWED }));
    await screen.findByText('Denúncia marcada com a revisada.');

    await fireEvent.press(control());

    await waitFor(() => expect(screen.queryByText(/Denúncia marcada com a/)).toBeNull());
  });

  describe('focus after resolving (WCAG 2.4.3)', () => {
    type Target = { props: { accessibilityRole?: string } };
    let send: jest.SpyInstance;
    /** The calls that moved the focus; other announcements of the screen do not count. */
    const focusTargets = () =>
      send.mock.calls
        .filter((call: unknown[]) => call[1] === 'focus')
        .map((call: unknown[]) => call[0] as Target);

    beforeEach(() => {
      send = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation();
      send.mockClear();
    });

    it('moves the focus to the title or the list of the page once the report is resolved, because the pressed button leaves', async () => {
      queueThatResolves();
      await renderQueue();
      const rows = await screen.findAllByTestId('report-row');
      expect(focusTargets()).toHaveLength(0);

      await fireEvent.press(within(rows[0]!).getByRole('button', { name: REVIEWED }));

      await waitFor(() => expect(focusTargets()).toHaveLength(1));
      // The ref is the instance of the element, not the one a query returns: checked by its props.
      expect(['header', 'list']).toContain(focusTargets()[0]!.props.accessibilityRole);
    });

    it('leaves the focus where it is when the resolution fails', async () => {
      queueThatResolves(undefined, { status: 403, code: 'INSUFFICIENT_ROLE' });
      await renderQueue();
      const rows = await screen.findAllByTestId('report-row');

      await fireEvent.press(within(rows[0]!).getByRole('button', { name: DISMISSED }));

      await screen.findByRole('alert');
      expect(focusTargets()).toHaveLength(0);
    });
  });

  it('tells an already resolved report (409) in a toast and keeps the list', async () => {
    queueThatResolves(undefined, { status: 409, code: 'REPORT_ALREADY_RESOLVED' });
    await renderQueue();
    const rows = await screen.findAllByTestId('report-row');

    await fireEvent.press(within(rows[0]!).getByRole('button', { name: REVIEWED }));

    expect(await screen.findByRole('alert')).toHaveTextContent("Aquesta denúncia ja s'ha resolt.");
    expect(screen.getByText(/Contingut denunciat 1/)).toBeTruthy();
    expect(screen.getByText(/Contingut denunciat 2/)).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Pendents', checked: true })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Torna-ho a provar' })).toBeNull();
  });

  it('tells a forbidden resolution (403) in a toast and keeps the list', async () => {
    queueThatResolves(undefined, { status: 403, code: 'INSUFFICIENT_ROLE' });
    await renderQueue();
    const rows = await screen.findAllByTestId('report-row');

    await fireEvent.press(within(rows[0]!).getByRole('button', { name: DISMISSED }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'El teu rol no permet fer aquesta acció.',
    );
    expect(screen.getAllByTestId('report-row')).toHaveLength(2);
  });

  it('tells a report that no longer exists (404) in a toast', async () => {
    queueThatResolves(undefined, { status: 404, code: 'REPORT_NOT_FOUND' });
    await renderQueue();
    const rows = await screen.findAllByTestId('report-row');

    await fireEvent.press(within(rows[0]!).getByRole('button', { name: REVIEWED }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Aquesta denúncia ja no existeix.');
  });
});

describe('ReportsQueue accessibility (TG-80 criteri 8)', () => {
  it('gives the resolve buttons a name and a touch target of the minimum of the theme', async () => {
    mockApi(() => jsonResponse(makeReportPage([makeReport(1)])));
    await renderQueue();
    const row = (await screen.findAllByTestId('report-row'))[0]!;

    for (const name of [REVIEWED, DISMISSED]) {
      const button = within(row).getByRole('button', { name });
      expect(StyleSheet.flatten(button.props.style).minHeight).toBeGreaterThanOrEqual(touch.min);
    }
  });

  it('gives every filter a touch target of the minimum of the theme', async () => {
    mockApi(() => jsonResponse(makeReportPage([makeReport(1)])));
    await renderQueue();
    await screen.findByText(/Contingut denunciat 1/);

    for (const radio of screen.getAllByRole('radio')) {
      expect(StyleSheet.flatten(radio.props.style).minHeight).toBeGreaterThanOrEqual(touch.min);
    }
    for (const chip of screen.getAllByRole('checkbox')) {
      expect(StyleSheet.flatten(chip.props.style).minHeight).toBeGreaterThanOrEqual(touch.min);
    }
  });
});
