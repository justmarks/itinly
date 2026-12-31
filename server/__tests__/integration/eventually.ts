/**
 * Retry `assertion` until it passes, then return. If it still fails at the
 * deadline, rethrow its last error so Jest prints the usual diff.
 *
 * For stores that write to Postgres in the background (fire-and-forget):
 * the caller has no promise to await, and a fixed sleep fails whenever the
 * database is slower than the guess. The deadline sits below Jest's default
 * 5s test timeout so the assertion error surfaces instead of a timeout.
 *
 * Only proves that something becomes true. Before waiting for a row to be
 * gone, wait for it to exist, or the check passes before the insert lands.
 */
export async function eventually(
  assertion: () => Promise<void>,
  { timeoutMs = 4000, intervalMs = 10 } = {},
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      await assertion();
      return;
    } catch (err) {
      if (Date.now() >= deadline) throw err;
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}
