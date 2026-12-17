/**
 * Run `fn` over `items` with at most `concurrency` calls in flight at
 * once, preserving result order. Used by fan-out paths (share-rule
 * backfill, cascade-revoke) so a user with N trips doesn't pay N
 * sequential round-trips.
 *
 * Concurrency is bounded (rather than `Promise.all` unbounded) so one
 * user's fan-out can't take every connection in the Postgres pool. If a worker
 * throws, every other in-flight worker drains then the aggregated
 * promise rejects with the first error — no half-done writes left
 * pending.
 */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (concurrency < 1) throw new Error("concurrency must be >= 1");
  const results = new Array<R>(items.length);
  let cursor = 0;
  let firstError: unknown = null;

  async function worker(): Promise<void> {
    while (firstError === null) {
      const i = cursor;
      cursor += 1;
      if (i >= items.length) return;
      try {
        results[i] = await fn(items[i] as T, i);
      } catch (err) {
        if (firstError === null) firstError = err;
        return;
      }
    }
  }

  const workers = Array.from(
    { length: Math.min(concurrency, items.length) },
    () => worker(),
  );
  await Promise.all(workers);
  if (firstError !== null) throw firstError;
  return results;
}
