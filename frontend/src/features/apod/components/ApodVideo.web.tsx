import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, StyleSheet, View } from 'react-native';

import { hostOf } from '../../../shared/security/safeUrl';
import { QuietButton } from '../../../shared/ui/QuietButton';

/**
 * Hosts that may be framed: keep in sync with `frame-src` in
 * `infra/nginx-proxy-manager/static.conf`. Checked here as well because an iframe
 * with `allow-scripts allow-same-origin` escapes its sandbox if it is served from our own
 * origin, and `onError` never fires for a frame the CSP blocks. `apod.nasa.gov` is not here:
 * it redirects to `science.nasa.gov`, which sends `X-Frame-Options: SAMEORIGIN` (TG-832).
 */
const ALLOWED_VIDEO_HOSTS = ['www.youtube.com'];

/**
 * The embed page only works inside a frame (as a page YouTube answers error 153): a link to the
 * video goes to its watch page (TG-832). The host was already checked against the allowlist.
 */
function watchUrl(url: string): string {
  const id = /^\/embed\/([\w-]+)/.exec(new URL(url).pathname)?.[1];
  return id ? `https://www.youtube.com/watch?v=${id}` : url;
}

/**
 * The page is cross-origin isolated (COEP credentialless, TG-66) but the browser has no
 * `credentialless` iframes (Firefox): the player would stay blocked (TG-832). Safari is not
 * isolated, so it keeps the frame.
 */
function framesAreBlocked(): boolean {
  const frames = (globalThis as { HTMLIFrameElement?: { prototype: object } }).HTMLIFrameElement;
  const hasCredentialless = frames !== undefined && 'credentialless' in frames.prototype;
  return (
    (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated === true &&
    !hasCredentialless
  );
}

interface Props {
  /** Plain https URL of the video (already checked by the caller with `safeHttpsUrl`). */
  url: string;
  label: string;
  onError: () => void;
}

/**
 * Web APOD video player (TG-327): `react-native-webview` does not exist on the web, so the
 * video goes in a sandboxed iframe. The sandbox keeps the embed from navigating the top page,
 * opening popups or submitting forms; the browser itself sends the Referer YouTube requires.
 * Only hosts in `ALLOWED_VIDEO_HOSTS` are framed; any other shows the screen's error text.
 */
export function ApodVideo({ url, label, onError }: Props) {
  const { t } = useTranslation();
  const host = hostOf(url);
  const allowed = host !== undefined && ALLOWED_VIDEO_HOSTS.includes(host);

  useEffect(() => {
    if (!allowed) onError();
  }, [allowed, onError]);

  if (!allowed) return null;

  if (framesAreBlocked()) {
    return (
      <View style={styles.center}>
        <QuietButton
          label={t('apod.openVideo')}
          accessibilityLabel={`${t('apod.openVideo')}: ${label}`}
          onPress={() => {
            Linking.openURL(watchUrl(url)).catch(() => undefined);
          }}
        />
      </View>
    );
  }

  return (
    <iframe
      data-testid="apod-video"
      title={label}
      src={url}
      sandbox="allow-scripts allow-same-origin allow-presentation"
      referrerPolicy="strict-origin-when-cross-origin"
      allow="fullscreen; picture-in-picture"
      allowFullScreen
      loading="lazy"
      // The page is cross-origin isolated (COEP credentialless, TG-66) and YouTube does not
      // send COEP: a credentialless frame is the only way the browser lets it load.
      // React DOM drops a boolean attribute whose value is falsy, and '' is falsy: it has to be true.
      {...{ credentialless: true }}
      onError={onError}
      style={{ width: '100%', height: '100%', border: 0 }}
    />
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
