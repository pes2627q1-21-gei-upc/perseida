// The errors of the offline mode that are swallowed on purpose (a failed wipe must never keep the
// session alive) still leave a trace: a stable code and the message, never data of the person.
export function logOfflineError(code: string, error: unknown): void {
  console.warn(`[offline] ${code}`, error instanceof Error ? error.message : 'unknown error');
}
