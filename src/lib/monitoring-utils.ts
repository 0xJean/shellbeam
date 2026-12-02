import { collectionConcurrency } from './collection-limits'

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Drain `items` with up to `collectionConcurrency(concurrency)` concurrent
 * workers, stopping early whenever `isCurrent()` returns false.
 */
export async function runBoundedHostPool<T>(
  items: readonly T[],
  concurrency: number,
  isCurrent: () => boolean,
  run: (item: T) => Promise<void>,
): Promise<void> {
  if (items.length === 0 || !isCurrent()) return
  const pending = items.slice()
  const workers = Math.max(1, Math.min(collectionConcurrency(concurrency), items.length))
  await Promise.all(
    Array.from({ length: workers }, async () => {
      while (pending.length > 0 && isCurrent()) {
        const item = pending.shift()
        if (item === undefined) return
        await run(item)
      }
    }),
  )
}
