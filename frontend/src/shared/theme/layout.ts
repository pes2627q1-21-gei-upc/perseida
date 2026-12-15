// Shape, spacing and motion tokens from tokens.md (ADR-0020).

export const radii = { sm: 8, md: 12, lg: 18, pill: 999 } as const;

export const spacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32, xxl: 48 } as const;

/** Minimum touch target: 44 pt (iOS) / 48 dp (Android). `large` is the diameter of the round button that is the only action of a screen (TG-868). */
export const touch = { min: 48, large: 96 } as const;

export const iconSizes = { sm: 20, md: 24, lg: 32 } as const;

/** Side of an avatar, in dp: the one of a user's public profile and of their quick card. */
export const avatarSizes = { profile: 72 } as const;

export const breakpoints = {
  phoneSmall: 360,
  phone: 390,
  tablet: 768,
  desktop: 1280,
  wide: 1536,
} as const;

/**
 * `ambient` is one cycle of the slow ambient motion (so-i-moviment.md: 6-12 s), such as the
 * halo of the active events on the map (TG-52). It freezes with reduced motion.
 */
export const duration = { fast: 120, base: 220, slow: 420, ambient: 6000 } as const;

/** Soft spring of the sheets that rise over the screen (Reanimated `withSpring` config). */
export const springs = { sheet: { damping: 18, stiffness: 180 } } as const;

/** Blur intensity of glass layers (expo-blur, 1-100). */
export const blur = { glassLight: 40, glassStrong: 70 } as const;

/**
 * Width of the keyboard focus ring (WCAG 2.2 AA 2.4.7 and 2.4.13 ask for at least 2 px). The
 * colour is the `focusRing` of each theme.
 */
export const focusRingWidth = 3;

/** The focus ring as a `boxShadow`, around any focusable element. */
export function focusRingShadow(color: string) {
  return `0 0 0 ${focusRingWidth}px ${color}`;
}

/** Readable line length on wide screens. */
export const readingMaxWidth = 720;
