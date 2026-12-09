const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');

const config = getDefaultConfig(__dirname);

// expo-sqlite on the web (TG-66), as the Expo docs say ("Web setup" of expo-sqlite):
// - its SQLite engine is a WebAssembly module, which Metro must bundle as an asset;
// - it needs SharedArrayBuffer, so the page must be cross-origin isolated (COOP + COEP).
//   `credentialless`, not `require-corp`: third-party images without CORP still load.
// Production sends the same headers from nginx-proxy-manager (infra/nginx-proxy-manager/static.conf).
config.resolver.assetExts.push('wasm');

// Set before withNativeWind: NativeWind keeps this one and runs it after its own.
config.server.enhanceMiddleware = (middleware) => (req, res, next) => {
  // The Google sign-in popup comes back to /oauth/callback and must reach window.opener:
  // that page is served without COOP, and the opener keeps allow-popups.
  if (!req.url.startsWith('/oauth/callback')) {
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  }
  res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
  return middleware(req, res, next);
};

module.exports = withNativeWind(config, { input: './global.css' });
