// expo-sqlite on the web (TG-66): Metro must serve its WebAssembly module as an asset, and the
// development server must send COOP/COEP so the page is cross-origin isolated
// (SharedArrayBuffer). Expo docs, expo-sqlite, "Web setup". In production nginx-proxy-manager
// sends the same headers (infra/nginx-proxy-manager/static.conf).

type Request = {
  url: string;
  originalUrl: string;
  method: string;
  headers: Record<string, string>;
};
type FakeResponse = {
  headers: Record<string, string>;
  setHeader: (name: string, value: string) => void;
};
type Middleware = (req: Request, res: FakeResponse, next: (error?: unknown) => void) => void;

// eslint-disable-next-line @typescript-eslint/no-require-imports
const metroConfig = require('../metro.config.js') as {
  resolver: { assetExts: string[]; sourceExts: string[] };
  server: { enhanceMiddleware?: (middleware: Middleware, server: unknown) => Middleware };
};

// The smallest Metro server that NativeWind's own enhanceMiddleware accepts: it waits for the
// dependency graph and patches the file system and the bundler before passing the request on.
function fakeMetroServer() {
  const bundler = {
    getDependencyGraph: async () => ({ _haste: {}, _fileSystem: { getSha1: () => '' } }),
    transformFile: async () => ({}),
  };
  return { getBundler: () => ({ getBundler: () => bundler }) };
}

function fakeResponse(): FakeResponse {
  const headers: Record<string, string> = {};
  return { headers, setHeader: (name, value) => (headers[name] = value) };
}

describe('metro.config.js (expo-sqlite on the web)', () => {
  it('bundles .wasm files as assets, not as source', () => {
    expect(metroConfig.resolver.assetExts).toContain('wasm');
    expect(metroConfig.resolver.sourceExts).not.toContain('wasm');
  });

  it('keeps the NativeWind CSS pipeline', () => {
    // withNativeWind adds css to sourceExts; losing it would break the styles.
    expect(metroConfig.resolver.sourceExts).toContain('css');
  });

  async function serve(url: string): Promise<FakeResponse> {
    const enhance = metroConfig.server.enhanceMiddleware;
    expect(typeof enhance).toBe('function');

    const res = fakeResponse();
    const req: Request = { url, originalUrl: url, method: 'GET', headers: {} };
    // Metro's own middleware: it must still receive the request, after the headers are set.
    return new Promise<FakeResponse>((resolve, reject) => {
      const metroMiddleware: Middleware = (_req, response) => resolve(response);
      enhance!(metroMiddleware, fakeMetroServer())(req, res, (error) =>
        reject(error ?? new Error('Metro did not get the request')),
      );
    });
  }

  it.each(['/', '/oauth/callback'])(
    'sends COOP same-origin and COEP credentialless on %s, so SQLite keeps its isolation (TG-849)',
    async (url) => {
      // Google comes back to /oauth/callback in the same tab, not in a popup: no exception needed.
      const response = await serve(url);
      expect(response.headers['Cross-Origin-Opener-Policy']).toBe('same-origin');
      expect(response.headers['Cross-Origin-Embedder-Policy']).toBe('credentialless');
    },
  );
});
