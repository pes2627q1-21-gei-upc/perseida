import { useSyncExternalStore } from 'react';

import { getSavedThemeMode, saveThemeMode } from './themeStorage';

/** What the person chose in the profile (TG-947): «Clar», «Fosc» or follow the system. */
export type ThemeMode = 'system' | 'light' | 'dark';

export const THEME_MODES: readonly ThemeMode[] = ['light', 'dark', 'system'];

export function isThemeMode(value: unknown): value is ThemeMode {
  return typeof value === 'string' && (THEME_MODES as readonly string[]).includes(value);
}

// A tiny store, read with useSyncExternalStore: the theme is needed by every screen, so the
// choice cannot live in the state of the profile screen.
let current: ThemeMode = 'system';
let hydrated = false;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

// Stryker disable all: subscribe runs on every render of every screen, so each mutant here
// reruns the whole suite and the CI mutation job times out (TG-947). themeMode.test covers it.
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
// Stryker restore all

/** Changes the mode of every screen at once and keeps it on the device. */
export async function setThemeMode(mode: ThemeMode): Promise<void> {
  hydrated = true;
  if (mode !== current) {
    current = mode;
    emit();
  }
  await saveThemeMode(mode);
}

/**
 * Reads the mode saved on the device, once, when the app opens (root layout); a choice made
 * meanwhile stands. Not done by the hook, so screens never touch the device storage.
 */
export async function hydrateThemeMode(): Promise<void> {
  if (hydrated) return;
  hydrated = true;
  const saved = await getSavedThemeMode();
  if (saved && saved !== current) {
    current = saved;
    emit();
  }
}

export function useThemeMode(): ThemeMode {
  // Stryker disable all: read on every render of every screen (see `subscribe`).
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => current,
  );
  // Stryker restore all
}
