/**
 * Fetches the share-snapshot the backend stored at share-creation time,
 * used by `generateMetadata` on the shared-trip routes so unfurl
 * previews show the actual trip title and date range instead of the
 * site's default OG description.
 *
 * Runs server-side (Node serverless) and calls the API's public
 * `GET /shared/:token/preview` endpoint, which reads the Postgres
 * `share_snapshots` table. (Until Dec 2026 this read an Upstash Redis
 * hash directly.) Keep the response shape in sync with
 * `server/src/services/share-snapshot-store.ts`.
 */

export interface ShareSnapshot {
  title: string;
  startDate: string;
  endDate: string;
  dayCount: number;
}

const API_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001/api/v1";

// Crawlers give up on slow pages, and the metadata is a nice-to-have, so
// don't let a slow API hold the page render for long.
const PREVIEW_TIMEOUT_MS = 2500;

function isShareSnapshot(value: unknown): value is ShareSnapshot {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.title === "string" &&
    typeof v.startDate === "string" &&
    typeof v.endDate === "string" &&
    typeof v.dayCount === "number"
  );
}

// Truncate so log entries are grep-able without persisting full
// capability tokens in Vercel's log retention.
function tokenTag(token: string): string {
  return token.slice(0, 8);
}

export type ShareLookupOutcome = "hit" | "miss" | "error";

function logLookup(
  token: string,
  outcome: ShareLookupOutcome,
  durationMs: number,
  errorMessage?: string,
): void {
  console.log(
    JSON.stringify({
      event: "share.snapshot.lookup",
      tokenTag: tokenTag(token),
      outcome,
      durationMs,
      ...(errorMessage ? { error: errorMessage } : {}),
    }),
  );
}

/**
 * Returns the snapshot for a share token, or null if the token is
 * unknown or the API can't be reached. Never throws — failure paths
 * just degrade to the static fallback metadata in `layout.tsx`.
 */
export async function getShareSnapshot(
  token: string,
): Promise<ShareSnapshot | null> {
  const startedAt = Date.now();
  try {
    const res = await fetch(
      `${API_URL}/shared/${encodeURIComponent(token)}/preview`,
      {
        cache: "no-store",
        signal: AbortSignal.timeout(PREVIEW_TIMEOUT_MS),
      },
    );
    if (res.status === 404) {
      logLookup(token, "miss", Date.now() - startedAt);
      return null;
    }
    if (!res.ok) {
      logLookup(token, "error", Date.now() - startedAt, `HTTP ${res.status}`);
      return null;
    }
    const body: unknown = await res.json();
    if (!isShareSnapshot(body)) {
      logLookup(token, "error", Date.now() - startedAt, "unexpected body");
      return null;
    }
    logLookup(token, "hit", Date.now() - startedAt);
    return body;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logLookup(token, "error", Date.now() - startedAt, message);
    return null;
  }
}
