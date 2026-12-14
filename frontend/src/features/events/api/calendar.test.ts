import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import * as Sharing from 'expo-sharing';

import { problemResponse } from '../../../../__mocks__/apod';
import { AppError } from '../../../shared/errors';
import { clearTokens, saveTokens } from '../../auth/tokenStorage';
import { exportEventCalendar } from './calendar';

// TG-76 (task #683): deliver the .ics of an event to the phone (share sheet) and to the web
// (download). The endpoint is public: no session, no token, no calendar permission.

// expo-file-system and expo-sharing are native: an in-memory file system and a spy stand in.
// The fake mirrors the class API of SDK 58 (`new File(Paths.cache, name)`, `create`, `write`,
// `delete`, `exists`, `uri`) so the tests check what is on "disk" at every moment. As in the SDK,
// `write` is asynchronous: the content only lands on "disk" a tick later.
jest.mock('expo-file-system', () => {
  const files = new Map<string, string>();
  const created: string[] = [];
  const join = (parts: (string | { uri: string })[]) =>
    parts
      .map((part) => (typeof part === 'string' ? part : part.uri))
      .join('/')
      .replace(/\/{2,}/g, '/')
      .replace('file:/', 'file:///');
  class File {
    readonly uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = join(parts);
    }
    get exists() {
      return files.has(this.uri);
    }
    create() {
      files.set(this.uri, '');
      created.push(this.uri);
    }
    async write(content: string) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      files.set(this.uri, content);
    }
    delete() {
      if (!files.delete(this.uri)) throw new Error('file does not exist');
    }
  }
  return {
    File,
    Paths: { cache: { uri: 'file:///mock/cache/' } },
    __files: files,
    __created: created,
  };
});

// SecureStore is native: an in-memory store stands in for the device keychain.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

jest.mock('expo-sharing', () => ({
  isAvailableAsync: jest.fn(),
  shareAsync: jest.fn(),
}));

const EVENT_ID = 'evt-123';
const ICS = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n';
const CACHE_URI = 'file:///mock/cache/perseida-evt-123.ics';

const files = (FileSystem as unknown as { __files: Map<string, string> }).__files;
const created = (FileSystem as unknown as { __created: string[] }).__created;
const isAvailableAsync = Sharing.isAvailableAsync as jest.Mock;
const shareAsync = Sharing.shareAsync as jest.Mock;

function icsResponse(body = ICS) {
  return new Response(body, { status: 200, headers: { 'content-type': 'text/calendar' } });
}

function mockFetch(response: () => Response) {
  return jest.spyOn(globalThis, 'fetch').mockImplementation(async () => response());
}

function sent(spy: jest.SpyInstance) {
  const request = spy.mock.calls[0][0] as Request;
  return { url: new URL(request.url), method: request.method, request };
}

beforeEach(() => {
  files.clear();
  created.length = 0;
  isAvailableAsync.mockReset().mockResolvedValue(true);
  shareAsync.mockReset().mockResolvedValue(undefined);
});

afterEach(async () => {
  await clearTokens();
  jest.restoreAllMocks();
});

describe('exportEventCalendar with a session (TG-862)', () => {
  it('then tells the server, so the export counts for the fites', async () => {
    await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
    const spy = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input) =>
        (input as Request).method === 'POST' ? new Response(null, { status: 204 }) : icsResponse(),
      );

    await exportEventCalendar(EVENT_ID);

    const record = spy.mock.calls
      .map(([input]) => input as Request)
      .find((r) => r.method === 'POST');
    expect(record && new URL(record.url).pathname).toBe('/api/events/evt-123/calendar-exports');
    expect(record?.headers.get('authorization')).toBe('Bearer access-1');
  });

  it('still exports when telling the server fails', async () => {
    await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
    jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input) =>
        (input as Request).method === 'POST'
          ? problemResponse(503, 'DATABASE_UNAVAILABLE')
          : icsResponse(),
      );

    await expect(exportEventCalendar(EVENT_ID)).resolves.toBeUndefined();
    expect(shareAsync).toHaveBeenCalledTimes(1);
  });

  it('still exports when the session cannot be read from the device', async () => {
    const getItem = jest.mocked(SecureStore.getItemAsync);
    const read = getItem.getMockImplementation();
    getItem.mockRejectedValue(new Error('keychain unavailable'));
    jest.spyOn(globalThis, 'fetch').mockImplementation(async () => icsResponse());

    try {
      await expect(exportEventCalendar(EVENT_ID)).resolves.toBeUndefined();
    } finally {
      if (read) getItem.mockImplementation(read);
    }
    expect(shareAsync).toHaveBeenCalledTimes(1);
  });
});

describe('exportEventCalendar on the phone (TG-76, criterion 12)', () => {
  it('asks the public GET /api/events/{id}/calendar.ics once, with no session', async () => {
    const spy = mockFetch(() => icsResponse());

    await exportEventCalendar(EVENT_ID);

    expect(spy).toHaveBeenCalledTimes(1);
    const { url, method, request } = sent(spy);
    expect(method).toBe('GET');
    expect(url.origin).toBe('http://api.test');
    expect(url.pathname).toBe('/api/events/evt-123/calendar.ics');
    expect(request.headers.get('authorization')).toBeNull();
  });

  it('opens the share sheet with the downloaded file, text/calendar and the calendar UTI', async () => {
    mockFetch(() => icsResponse());
    let contentWhenShared: string | undefined;
    shareAsync.mockImplementation(async () => {
      contentWhenShared = files.get(CACHE_URI);
    });

    await expect(exportEventCalendar(EVENT_ID)).resolves.toBeUndefined();

    expect(isAvailableAsync).toHaveBeenCalledTimes(1);
    expect(shareAsync).toHaveBeenCalledTimes(1);
    expect(shareAsync).toHaveBeenCalledWith(CACHE_URI, {
      mimeType: 'text/calendar',
      UTI: 'public.calendar-event',
    });
    // The file the sheet receives holds exactly the .ics the server sent.
    expect(contentWhenShared).toBe(ICS);
  });

  it('stores the temporary file in the cache under a name derived from the id only', async () => {
    mockFetch(() => icsResponse());

    await exportEventCalendar(EVENT_ID);

    expect(shareAsync.mock.calls[0][0]).toBe('file:///mock/cache/perseida-evt-123.ics');
    expect(created.every((uri) => uri.startsWith('file:///mock/cache/'))).toBe(true);
  });

  it('deletes the temporary file once the sheet is closed', async () => {
    mockFetch(() => icsResponse());

    await exportEventCalendar(EVENT_ID);

    expect(created).toContain(CACHE_URI);
    expect(files.size).toBe(0);
  });

  it('deletes the temporary file and rejects with a retryable SHARE_FAILED AppError when sharing fails', async () => {
    mockFetch(() => icsResponse());
    shareAsync.mockRejectedValue(new Error('share sheet crashed'));

    const failure = await exportEventCalendar(EVENT_ID).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ kind: 'http', code: 'SHARE_FAILED', retryable: true });
    expect((failure as Error).message).not.toContain('share sheet crashed');
    expect(created).toContain(CACHE_URI);
    expect(files.size).toBe(0);
  });

  it('rejects with SHARE_FAILED and removes the file when writing it fails', async () => {
    mockFetch(() => icsResponse());
    // Like the SDK, the failure arrives as a rejected promise, not as a synchronous throw.
    jest.spyOn(FileSystem.File.prototype, 'write').mockImplementation(async () => {
      throw new Error('disk full');
    });

    const failure = await exportEventCalendar(EVENT_ID).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ code: 'SHARE_FAILED', retryable: true });
    expect(shareAsync).not.toHaveBeenCalled();
    expect(files.size).toBe(0);
  });

  it('rejects with SHARE_FAILED when the temporary file cannot be created', async () => {
    mockFetch(() => icsResponse());
    jest.spyOn(FileSystem.File.prototype, 'create').mockImplementation(() => {
      throw new Error('no space left');
    });

    const failure = await exportEventCalendar(EVENT_ID).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ code: 'SHARE_FAILED', retryable: true });
    expect(shareAsync).not.toHaveBeenCalled();
    expect(files.size).toBe(0);
  });

  it('rejects with a non-retryable AppError and cleans up when the device cannot share', async () => {
    mockFetch(() => icsResponse());
    isAvailableAsync.mockResolvedValue(false);

    const failure = await exportEventCalendar(EVENT_ID).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ kind: 'http', code: 'SHARING_UNAVAILABLE', retryable: false });
    expect(shareAsync).not.toHaveBeenCalled();
    expect(files.size).toBe(0);
  });

  it('rejects with the AppError of the problem when the event does not exist (404)', async () => {
    mockFetch(() => problemResponse(404, 'EVENT_NOT_FOUND'));

    const failure = await exportEventCalendar(EVENT_ID).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({
      kind: 'http',
      code: 'EVENT_NOT_FOUND',
      status: 404,
      retryable: false,
    });
    expect(isAvailableAsync).not.toHaveBeenCalled();
    expect(shareAsync).not.toHaveBeenCalled();
    expect(files.size).toBe(0);
  });

  // openapi-fetch returns `data: undefined` (not a string) for a 204 or a `content-length: 0`.
  it.each([
    ['a 204', () => new Response(null, { status: 204 }), 204],
    [
      'a 200 with content-length 0',
      () => new Response(null, { status: 200, headers: { 'content-length': '0' } }),
      200,
    ],
  ])(
    'rejects with a non-retryable INVALID_RESPONSE AppError on %s and shares nothing',
    async (_label, response, status) => {
      mockFetch(response);

      const failure = await exportEventCalendar(EVENT_ID).catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(AppError);
      expect(failure).toMatchObject({
        kind: 'http',
        code: 'INVALID_RESPONSE',
        status,
        retryable: false,
      });
      expect(isAvailableAsync).not.toHaveBeenCalled();
      expect(shareAsync).not.toHaveBeenCalled();
      expect(created).toHaveLength(0);
      expect(files.size).toBe(0);
    },
  );

  it('rejects with a retryable NETWORK_ERROR AppError when there is no connection', async () => {
    jest.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Network request failed'));

    const failure = await exportEventCalendar(EVENT_ID).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ kind: 'network', code: 'NETWORK_ERROR', retryable: true });
    expect(shareAsync).not.toHaveBeenCalled();
    expect(files.size).toBe(0);
  });
});

describe('exportEventCalendar on the web (TG-76, criterion 12)', () => {
  const BLOB_URL = 'blob:http://localhost/abc-123';
  let anchor: {
    href: string;
    download: string;
    style: Record<string, string>;
    click: jest.Mock;
    remove: jest.Mock;
  };
  let hrefWhenClicked: string | undefined;
  let createObjectURL: jest.Mock;
  let revokeObjectURL: jest.Mock;
  const originalDocument = (globalThis as { document?: unknown }).document;
  const originalCreate = URL.createObjectURL;
  const originalRevoke = URL.revokeObjectURL;

  beforeEach(() => {
    jest.replaceProperty(Platform, 'OS', 'web');
    hrefWhenClicked = undefined;
    anchor = {
      href: '',
      download: '',
      style: {},
      click: jest.fn(() => {
        hrefWhenClicked = anchor.href;
      }),
      remove: jest.fn(),
    };
    // Jest runs in Node: there is no DOM, so the browser pieces the download needs are stubs.
    (globalThis as { document?: unknown }).document = {
      createElement: jest.fn(() => anchor),
      body: { appendChild: jest.fn(), removeChild: jest.fn() },
    };
    createObjectURL = jest.fn(() => BLOB_URL);
    revokeObjectURL = jest.fn();
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = revokeObjectURL;
  });

  afterEach(() => {
    (globalThis as { document?: unknown }).document = originalDocument;
    URL.createObjectURL = originalCreate;
    URL.revokeObjectURL = originalRevoke;
  });

  it('downloads perseida-<id>.ics from the public endpoint', async () => {
    const spy = mockFetch(() => icsResponse());

    await expect(exportEventCalendar(EVENT_ID)).resolves.toBeUndefined();

    const { url, method } = sent(spy);
    expect(method).toBe('GET');
    expect(url.pathname).toBe('/api/events/evt-123/calendar.ics');
    expect(anchor.download).toBe('perseida-evt-123.ics');
    expect(hrefWhenClicked).toBe(BLOB_URL);
    expect(anchor.click).toHaveBeenCalledTimes(1);
  });

  it('builds the file from the .ics the server sent, typed text/calendar', async () => {
    mockFetch(() => icsResponse());

    await exportEventCalendar(EVENT_ID);

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    const blob = createObjectURL.mock.calls[0][0] as Blob;
    expect(blob.type).toContain('text/calendar');
    expect(await blob.text()).toBe(ICS);
  });

  it('keeps the link in the page while it is clicked and removes it afterwards', async () => {
    mockFetch(() => icsResponse());
    const { body } = (globalThis as unknown as { document: { body: { appendChild: jest.Mock } } })
      .document;
    let inPageWhenClicked = false;
    anchor.click.mockImplementation(() => {
      inPageWhenClicked = body.appendChild.mock.calls.some(([node]) => node === anchor);
    });

    await exportEventCalendar(EVENT_ID);

    expect(inPageWhenClicked).toBe(true);
    expect(anchor.remove).toHaveBeenCalledTimes(1);
  });

  it('releases the object URL only after the browser had time to start the download', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });
    try {
      mockFetch(() => icsResponse());

      await exportEventCalendar(EVENT_ID);

      expect(anchor.click).toHaveBeenCalledTimes(1);
      expect(revokeObjectURL).not.toHaveBeenCalled();

      jest.runAllTimers();

      expect(revokeObjectURL).toHaveBeenCalledTimes(1);
      expect(revokeObjectURL).toHaveBeenCalledWith(BLOB_URL);
    } finally {
      jest.useRealTimers();
    }
  });

  it('does not use expo-sharing nor the file system', async () => {
    mockFetch(() => icsResponse());

    await exportEventCalendar(EVENT_ID);

    expect(isAvailableAsync).not.toHaveBeenCalled();
    expect(shareAsync).not.toHaveBeenCalled();
    expect(created).toHaveLength(0);
  });

  it('rejects with the AppError of the problem on a 404 and downloads nothing', async () => {
    mockFetch(() => problemResponse(404, 'EVENT_NOT_FOUND'));

    const failure = await exportEventCalendar(EVENT_ID).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ code: 'EVENT_NOT_FOUND', status: 404 });
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(anchor.click).not.toHaveBeenCalled();
  });

  it('rejects with a retryable NETWORK_ERROR AppError when there is no connection', async () => {
    jest.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));

    const failure = await exportEventCalendar(EVENT_ID).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ kind: 'network', code: 'NETWORK_ERROR', retryable: true });
    expect(anchor.click).not.toHaveBeenCalled();
  });
});
