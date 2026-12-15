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

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Changes the mode of every screen at once and keeps it on the device. */
export async function setThemeMode(mode: ThemeMode): Promise<void> {
  hydrated = true;
  if (mode !== current) {
    current = mode;
    emit();
  }
  await saveThemeMode(mode);
}

/** Reads the mode saved on the device, once; a choice made meanwhile stands. */
async function hydrate() {
  if (hydrated) return;
  hydrated = true;
  const saved = await getSavedThemeMode();
  if (saved && saved !== current) {
    current = saved;
    emit();
  }
}

export function useThemeMode(): ThemeMode {
  // Reads the device once, on the first use. Not an effect: some callers use the theme outside
  // a component (the hook is only a store read) and `hydrate` is idempotent and async.
  void hydrate();
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => current,
  );
}
