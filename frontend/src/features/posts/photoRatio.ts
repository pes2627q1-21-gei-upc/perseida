/** Frame of a photo while it loads (TG-96). */
// Stryker disable next-line ArithmeticOperator: aspect ratio is purely visual
export const PHOTO_RATIO = 4 / 3;

/** The photo never takes more than this height, whatever its proportion. */
export const PHOTO_MAX_HEIGHT = 320;

/**
 * The proportion of a loaded photo, or null if its size is not known. On phones the size comes
 * in `source`; react-native-web passes the load event of the DOM instead, with no `source`, and
 * the size is that of the image element (`target.naturalWidth/Height`).
 */
export function loadedRatio(nativeEvent: {
  source?: { width: number; height: number };
  target?: { naturalWidth?: number; naturalHeight?: number };
}): number | null {
  const width = nativeEvent.source?.width ?? nativeEvent.target?.naturalWidth ?? 0;
  const height = nativeEvent.source?.height ?? nativeEvent.target?.naturalHeight ?? 0;
  return width > 0 && height > 0 ? width / height : null;
}
