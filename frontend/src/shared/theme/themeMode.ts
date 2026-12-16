import { useSyncExternalStore } from 'react';

import { getSavedThemeMode, saveThemeMode } from './themeStorage';

/**
 * What the person chose in the profile (TG-947, TG-967): follow the system, «Clar», «Posta»,
 * «Fosc» or «Vermell».
 */
export type ThemeMode = 'system' | 'light' | 'posta' | 'dark' | 'vermell';

export const THEME_MODES: readonly ThemeMode[] = ['system', 'light', 'posta', 'dark', 'vermell'];

export function isThemeMode(value: unknown): value is ThemeMode {
  return typeof value === 'string' && (THEME_MODES as readonly string[]).includes(value);
}

// A tiny store, read with useSyncExternalStore: the theme is needed by every screen, so the
// choice cannot live in the state of the profile screen.
let current: ThemeMode = 'system';
let hydrated = false;
// Set when the person picks a mode: a reading of the device still pending must not undo it.
let chosen = false;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Changes the mode of every screen at once and keeps it on the device. */
export async function setThemeMode(mode: ThemeMode): Promise<void> {
  hydrated = true;
  chosen = true;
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
  if (chosen) return;
  if (saved && saved !== current) {
    current = saved;
    emit();
  }
}

export function useThemeMode(): ThemeMode {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => current,
  );
}
