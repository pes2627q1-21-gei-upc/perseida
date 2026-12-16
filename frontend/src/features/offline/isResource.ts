/** Whether the `current` of a STALE_WRITE is a resource that can go into the cache (it has an id). */
export function isResource(current: unknown): current is { id: string } {
  return typeof current === 'object' && current !== null && 'id' in current;
}
