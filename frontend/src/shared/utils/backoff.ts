/** Between half the base and the base, so clients do not all come back at once. */
export function jitter(base: number): number {
  return base / 2 + (base / 2) * Math.random();
}
